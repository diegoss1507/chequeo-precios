# Base de datos madre del chequeo de precios por WhatsApp.
#
# Este archivo va SOLO EN ASCII (Windows PowerShell 5.1 lee mal los acentos de un
# archivo sin BOM). Los textos con acento se escriben como U('exhibici\u00f3n').
#
#   base.ps1 cargar <chat.zip> [otro.zip ...]   lee los chats y agrega las capturas a la base
#   base.ps1 estado                             cuenta lo que hay en la base
#   base.ps1 abrir                              deja una copia legible en privado\base.json
#   base.ps1 guardar                            cifra privado\base.json y lo deja como la base
#   base.ps1 clave [-Nueva <clave>]             cambia la clave de la pagina
#   base.ps1 publicar                           sube los cambios a GitHub
#
# Opciones de prueba:  -Base <otra base.js>  -Clave <clave en vez de privado\clave.txt>  -Json <otra copia legible>
param(
  [Parameter(Position = 0)][string]$Accion = 'ayuda',
  [Parameter(Position = 1, ValueFromRemainingArguments = $true)][string[]]$Entradas,
  [string]$Base,
  [string]$Clave,
  [string]$Nueva,
  [string]$Json
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Web.Extensions
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$Inv = [Globalization.CultureInfo]::InvariantCulture
$Utf8 = New-Object System.Text.UTF8Encoding($false)
$ITER = 600000
$Raiz = Split-Path -Parent $PSScriptRoot
if (-not $Base) { $Base = Join-Path $Raiz 'datos\base.js' }
$Privado = Join-Path $Raiz 'privado'
$RutaClave = Join-Path $Privado 'clave.txt'
$RutaJson = Join-Path $Privado 'base.json'
if ($Json) { $RutaJson = $Json }
$script:Sal = $null

function U([string]$s) { return [regex]::Unescape($s) }

# ---------------------------------------------------------------- JSON

$ReCtl = New-Object regex '[\x00-\x1f\u2028\u2029]'
$EvalCtl = [Text.RegularExpressions.MatchEvaluator] { param($m) '\u{0:x4}' -f [int][char]$m.Value }

function Ser {
  $s = New-Object System.Web.Script.Serialization.JavaScriptSerializer
  $s.MaxJsonLength = [int]::MaxValue
  return $s
}

function JCadena([string]$s) {
  $t = $s.Replace('\', '\\').Replace('"', '\"')
  if ($ReCtl.IsMatch($t)) { $t = $ReCtl.Replace($t, $EvalCtl) }
  return '"' + $t + '"'
}

function JEscalar($o) {
  if ($null -eq $o) { return 'null' }
  if ($o -is [string]) { return (JCadena $o) }
  if ($o -is [bool]) { if ($o) { return 'true' } else { return 'false' } }
  if ($o -is [ValueType]) { return ([IConvertible]$o).ToString($Inv) }
  return $null
}

# Los dos primeros niveles van un elemento por renglon para que base.json se pueda leer y editar.
function JValor($o, [Text.StringBuilder]$sb, [int]$prof) {
  $e = JEscalar $o
  if ($null -ne $e) { [void]$sb.Append($e); return }
  $sep = ','
  $salto = ''
  if ($prof -le 1) { $sep = ",`n"; $salto = "`n" }
  $i = 0
  if ($o -is [Collections.IDictionary]) {
    [void]$sb.Append('{').Append($salto)
    foreach ($k in @($o.Keys)) {
      if ($i -gt 0) { [void]$sb.Append($sep) }
      $i++
      [void]$sb.Append((JCadena ([string]$k))).Append(':')
      JValor $o[$k] $sb ($prof + 1)
    }
    [void]$sb.Append($salto).Append('}')
    return
  }
  if ($o -is [Collections.IEnumerable]) {
    [void]$sb.Append('[').Append($salto)
    foreach ($x in $o) {
      if ($i -gt 0) { [void]$sb.Append($sep) }
      $i++
      $e = JEscalar $x
      if ($null -ne $e) { [void]$sb.Append($e) } else { JValor $x $sb ($prof + 1) }
    }
    [void]$sb.Append($salto).Append(']')
    return
  }
  throw "Tipo que no se puede guardar: $($o.GetType().FullName)"
}

function AJson($o) {
  $sb = New-Object Text.StringBuilder
  JValor $o $sb 0
  return $sb.ToString()
}

# ---------------------------------------------------------------- Clave y cifrado
# PBKDF2-SHA256 -> 64 bytes: 32 para AES-256-CBC y 32 para HMAC-SHA256 (cifrar y luego firmar).
# La pagina (js/cifrado.js) hace lo mismo con WebCrypto.

$Palabras = 'arroz', 'avena', 'trigo', 'maiz', 'chile', 'pasa', 'nuez', 'canela', 'frijol', 'lenteja', 'alpiste', 'girasol', 'garbanza', 'jamaica', 'tamarindo', 'almendra', 'ciruela', 'arandano', 'piloncillo', 'granel', 'costal', 'bascula', 'anaquel', 'etiqueta', 'bodega', 'tienda', 'rutero', 'semilla', 'morita', 'guajillo', 'pasilla', 'puya', 'ancho', 'pinto', 'bayo', 'negro', 'peruano', 'palomero', 'bulto', 'pieza', 'kilo', 'precio', 'mayoreo', 'menudeo', 'zorro', 'abeto', 'milagro', 'morelos', 'sinaloa', 'tradicion', 'cosecha', 'molino', 'granero', 'silo', 'surco', 'milpa', 'mazorca', 'espiga', 'vaina', 'cascara', 'harina', 'salvado', 'comal', 'metate'

function Azar([int]$n) {
  $b = New-Object byte[] $n
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  $rng.GetBytes($b)
  $rng.Dispose()
  return , $b
}

function NuevaClave {
  $b = Azar 8
  $p = @()
  for ($i = 0; $i -lt 4; $i++) { $p += $Palabras[$b[$i] % 64] }
  $n = ([BitConverter]::ToUInt32($b, 4) % 9000) + 1000
  return (($p -join '-') + '-' + $n)
}

function LeerClave {
  if ($Clave) { return $Clave.Trim() }
  if (Test-Path -LiteralPath $RutaClave) {
    $c = ([IO.File]::ReadAllText($RutaClave, $Utf8)).Trim()
    if ($c) { return $c }
  }
  New-Item -ItemType Directory -Force $Privado | Out-Null
  $c = NuevaClave
  [IO.File]::WriteAllText($RutaClave, $c, $Utf8)
  Write-Host 'Se creo una clave nueva. Esta en privado\clave.txt'
  return $c
}

function Sub([byte[]]$a, [int]$ini, [int]$n) {
  $r = New-Object byte[] $n
  [Array]::Copy($a, $ini, $r, 0, $n)
  return , $r
}

function Derivar([string]$clave, [byte[]]$sal, [int]$iter) {
  $pw = $Utf8.GetBytes($clave.Normalize([Text.NormalizationForm]::FormC))
  $kdf = [System.Security.Cryptography.Rfc2898DeriveBytes]::new($pw, $sal, $iter, [System.Security.Cryptography.HashAlgorithmName]::SHA256)
  try { return , ($kdf.GetBytes(64)) } finally { $kdf.Dispose() }
}

function Firma([byte[]]$llaveMac, [byte[]]$iv, [byte[]]$datos) {
  $buf = New-Object byte[] ($iv.Length + $datos.Length)
  [Array]::Copy($iv, 0, $buf, 0, $iv.Length)
  [Array]::Copy($datos, 0, $buf, $iv.Length, $datos.Length)
  $h = [System.Security.Cryptography.HMACSHA256]::new($llaveMac)
  try { return , ($h.ComputeHash($buf)) } finally { $h.Dispose() }
}

function Comprimir([byte[]]$d) {
  $ms = New-Object IO.MemoryStream
  $gz = New-Object IO.Compression.GZipStream($ms, [IO.Compression.CompressionMode]::Compress)
  $gz.Write($d, 0, $d.Length)
  $gz.Close()
  return , $ms.ToArray()
}

function Descomprimir([byte[]]$d) {
  $ent = [IO.MemoryStream]::new($d)
  $gz = New-Object IO.Compression.GZipStream($ent, [IO.Compression.CompressionMode]::Decompress)
  $sal = New-Object IO.MemoryStream
  $gz.CopyTo($sal)
  $gz.Close()
  return , $sal.ToArray()
}

function LeerSobre {
  if (-not (Test-Path -LiteralPath $Base)) { return $null }
  $t = [IO.File]::ReadAllText($Base, $Utf8)
  $m = [regex]::Match($t, 'window\.BASE_CIFRADA\s*=\s*(\{.*\})\s*;', 'Singleline')
  if (-not $m.Success) { throw "No se reconoce el formato de $Base" }
  return (Ser).DeserializeObject($m.Groups[1].Value)
}

function AbrirBase {
  $sobre = LeerSobre
  if ($null -eq $sobre) { throw "No existe la base $Base. Crea privado\base.json y usa 'guardar'." }
  $sal = [Convert]::FromBase64String($sobre['sal'])
  $iv = [Convert]::FromBase64String($sobre['iv'])
  $datos = [Convert]::FromBase64String($sobre['datos'])
  $ll = Derivar (LeerClave) $sal ([int]$sobre['iter'])
  $mac = Firma (Sub $ll 32 32) $iv $datos
  if ([Convert]::ToBase64String($mac) -ne $sobre['mac']) { throw 'La clave no abre la base. Revisa privado\clave.txt' }
  $aes = [System.Security.Cryptography.Aes]::Create()
  $aes.Mode = [System.Security.Cryptography.CipherMode]::CBC
  $aes.Padding = [System.Security.Cryptography.PaddingMode]::PKCS7
  $aes.Key = (Sub $ll 0 32)
  $aes.IV = $iv
  $plano = $aes.CreateDecryptor().TransformFinalBlock($datos, 0, $datos.Length)
  $aes.Dispose()
  $script:Sal = $sal
  return (Ser).DeserializeObject($Utf8.GetString((Descomprimir $plano)))
}

function GuardarBase($db) {
  $ahora = (Get-Date).ToString('yyyy-MM-ddTHH:mm:ss', $Inv)
  $db['actualizado'] = $ahora
  $plano = Comprimir ($Utf8.GetBytes((AJson $db)))
  if ($null -eq $script:Sal) { $script:Sal = Azar 16 }
  $ll = Derivar (LeerClave) $script:Sal $ITER
  $aes = [System.Security.Cryptography.Aes]::Create()
  $aes.Mode = [System.Security.Cryptography.CipherMode]::CBC
  $aes.Padding = [System.Security.Cryptography.PaddingMode]::PKCS7
  $aes.Key = (Sub $ll 0 32)
  $aes.GenerateIV()
  $iv = $aes.IV
  $datos = $aes.CreateEncryptor().TransformFinalBlock($plano, 0, $plano.Length)
  $aes.Dispose()
  $mac = Firma (Sub $ll 32 32) $iv $datos
  $sobre = '{"v":1,"kdf":"PBKDF2-SHA256","cifrado":"AES-256-CBC+HMAC-SHA256","compresion":"gzip","iter":' + $ITER +
  ',"sal":"' + [Convert]::ToBase64String($script:Sal) + '","iv":"' + [Convert]::ToBase64String($iv) +
  '","mac":"' + [Convert]::ToBase64String($mac) + '","actualizado":"' + $ahora +
  '","datos":"' + [Convert]::ToBase64String($datos) + '"}'
  $txt = "// Base de datos cifrada del chequeo de precios. La escribe herramientas/base.ps1; no se edita a mano.`nwindow.BASE_CIFRADA = $sobre;`n"
  New-Item -ItemType Directory -Force (Split-Path -Parent $Base) | Out-Null
  [IO.File]::WriteAllText($Base, $txt, $Utf8)
}

# ---------------------------------------------------------------- Texto

function Limpio([string]$s) {
  if (-not $s) { return '' }
  $d = $s.ToUpperInvariant().Normalize([Text.NormalizationForm]::FormD)
  return ([regex]::Replace($d, '\p{Mn}+', '')).Normalize([Text.NormalizationForm]::FormC)
}

function ClaveNombre([string]$s) { return ([regex]::Replace((Limpio $s), '[^A-Z0-9]+', ' ')).Trim() }

function Recorte([string]$s, [int]$n) {
  $t = ([regex]::Replace($s, '\s*\n\s*', ' / ')).Trim()
  if ($t.Length -gt $n) { $t = $t.Substring(0, $n - 1) + (U '\u2026') }
  return $t
}

function Lista($x) {
  $l = New-Object Collections.ArrayList
  if ($null -ne $x) { foreach ($e in $x) { [void]$l.Add($e) } }
  return , $l
}

# ---------------------------------------------------------------- Leer el chat exportado

$ReCab = New-Object regex '^\[?(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4}),? +(\d{1,2}):(\d{2})(?::(\d{2}))?(?: ?([AaPp])\.? ?[Mm]\.?)?\]? (?:- )?(.*)$'
$ReAdjIos = New-Object regex '<(?:adjunto|attached): ?([^>]+)>'
$ReAdjAnd = New-Object regex '(?m)^(\S.*?\.\w{2,5}) \((?:archivo adjunto|file attached)\)[ \t]*$'
$ReOmitido = New-Object regex '(?i)<(?:Multimedia omitido|Media omitted)>|\b(?:imagen|foto|video|v\u00eddeo) omitid[oa]\b|\b(?:image|video) omitted\b'
$ReOmitidoOtro = '(?i)\b(?:audio|sticker|GIF|documento|contacto|ubicaci\u00f3n) omitid[oa]\b|\b(?:audio|sticker|GIF|document) omitted\b'
$ReEditado = '(?i)<(?:Se edit\u00f3 este mensaje|This message was edited)\.?>'
$ReEliminado = '(?i)^(?:Se elimin\u00f3 este mensaje|Eliminaste este mensaje|This message was deleted|You deleted this message)\.?$'
$ExtFoto = 'jpg', 'jpeg', 'png', 'webp', 'heic', 'mp4', 'mov', '3gp'

function EsFoto([string]$nombre) {
  $n = $nombre.Trim()
  if ($n -match '^STK') { return $false }
  if ($n -match '\.(\w{2,5})$') { return ($ExtFoto -contains $Matches[1].ToLowerInvariant()) }
  return $false
}

# Acepta el ZIP que exporta WhatsApp (Android o iPhone) o el .txt suelto. No extrae nada a disco.
function LeerChat([string]$ruta) {
  $nombre = [IO.Path]::GetFileName($ruta)
  if ($ruta -match '\.txt$') { return @{ nombre = $nombre; texto = [IO.File]::ReadAllText($ruta, $Utf8) } }
  $zip = [IO.Compression.ZipFile]::OpenRead($ruta)
  try {
    $txt = $zip.Entries | Where-Object { $_.FullName -match '\.txt$' } | Sort-Object Length -Descending | Select-Object -First 1
    if (-not $txt) { throw "El ZIP no trae el texto del chat: $nombre" }
    $sr = New-Object IO.StreamReader($txt.Open(), $Utf8)
    $t = $sr.ReadToEnd()
    $sr.Close()
    return @{ nombre = $nombre; texto = $t }
  }
  finally { $zip.Dispose() }
}

function Mensajes([string]$texto) {
  $texto = [regex]::Replace($texto, '[\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]', '')
  $texto = [regex]::Replace($texto, '[\u00A0\u202F]', ' ')
  $crudos = New-Object Collections.ArrayList
  $act = $null
  foreach ($l in ($texto -split "`r?`n")) {
    $m = $ReCab.Match($l)
    if ($m.Success) {
      $act = @{
        a = [int]$m.Groups[1].Value; b = [int]$m.Groups[2].Value; y = [int]$m.Groups[3].Value
        h = [int]$m.Groups[4].Value; mi = [int]$m.Groups[5].Value; s = [int]('0' + $m.Groups[6].Value)
        ap = $m.Groups[7].Value.ToUpperInvariant(); resto = $m.Groups[8].Value
      }
      [void]$crudos.Add($act)
    }
    elseif ($null -ne $act) { $act.resto = $act.resto + "`n" + $l }
  }
  # dia/mes o mes/dia: se decide con lo que traiga el propio chat
  $hayA = $false; $hayB = $false
  foreach ($c in $crudos) { if ($c.a -gt 12) { $hayA = $true }; if ($c.b -gt 12) { $hayB = $true } }
  $dmy = $true
  if (-not $hayA -and $hayB) { $dmy = $false }

  $res = New-Object Collections.ArrayList
  foreach ($c in $crudos) {
    $d = $c.a; $mo = $c.b
    if (-not $dmy) { $d = $c.b; $mo = $c.a }
    $y = $c.y; if ($y -lt 100) { $y += 2000 }
    $h = $c.h
    if ($c.ap -eq 'P' -and $h -lt 12) { $h += 12 } elseif ($c.ap -eq 'A' -and $h -eq 12) { $h = 0 }
    try { $dt = New-Object DateTime($y, $mo, $d, $h, $c.mi, $c.s) } catch { continue }
    $o = @{ dt = $dt; fecha = $dt.ToString('yyyy-MM-dd', $Inv); hora = $dt.ToString('HH:mm', $Inv); remitente = $null; texto = ''; fotos = 0; segs = $null }
    $resto = [string]$c.resto
    $pl = $resto
    $nl = $resto.IndexOf("`n")
    if ($nl -ge 0) { $pl = $resto.Substring(0, $nl) }
    $rem = $null; $txt = ''
    $i = $pl.IndexOf(': ')
    if ($i -gt 0) { $rem = $resto.Substring(0, $i); $txt = $resto.Substring($i + 2) }
    elseif ($pl.Length -gt 1 -and $pl.EndsWith(':')) { $rem = $pl.Substring(0, $pl.Length - 1); $txt = $resto.Substring($pl.Length) }
    if ($null -ne $rem) {
      $f = 0
      foreach ($x in $ReAdjIos.Matches($txt)) { if (EsFoto $x.Groups[1].Value) { $f++ } }
      $txt = $ReAdjIos.Replace($txt, '')
      foreach ($x in $ReAdjAnd.Matches($txt)) { if (EsFoto $x.Groups[1].Value) { $f++ } }
      $txt = $ReAdjAnd.Replace($txt, '')
      $f += $ReOmitido.Matches($txt).Count
      $txt = $ReOmitido.Replace($txt, '')
      $txt = [regex]::Replace($txt, $ReOmitidoOtro, '')
      $txt = ([regex]::Replace($txt, $ReEditado, '')).Trim()
      if ($txt -match $ReEliminado) { $txt = ''; $f = 0 }
      $o.remitente = ($rem -replace '^~\s*', '').Trim()
      $o.texto = $txt
      $o.fotos = $f
    }
    [void]$res.Add($o)
  }
  return , $res
}

# ---------------------------------------------------------------- Entender cada mensaje
# Formato de seis pasos: SIGLAS + ENTRADA | ANTES | DESPUES | PRECIOS | PRECIOS OK | AGOTADO | SIN ETIQUETA | SALIDA.
# Un mensaje que empieza con siglas del rutero y no trae ninguna de esas palabras es un REPORTE.

$ReSeg = New-Object regex '^[^A-Z0-9]*([A-Z][A-Z0-9]{2})(?![A-Z0-9])[\s:.,;\-]*(.*)$'
$RePasoInv = New-Object regex '^[^A-Z0-9]*(ENTRADA|ANTES|DESPUES|SALIDA)[^A-Z0-9]+([A-Z][A-Z0-9]{2})[^A-Z0-9]*$'

function TipoDe([string]$r) {
  $m = [regex]::Match($r, '^PRECIOS?[^A-Z0-9]*(?:OK|BIEN|CORRECTOS?|EN RANGO|SIN CAMBIOS?)(?![A-Z])')
  if ($m.Success) { return @{ tipo = 'PRECIOS OK'; largo = $m.Length } }
  $m = [regex]::Match($r, '^(ENTRADA|ANTES|DESPUES|SALIDA)(?![A-Z])')
  if ($m.Success) { return @{ tipo = $m.Groups[1].Value; largo = $m.Length } }
  $m = [regex]::Match($r, '^PRECIOS?(?![A-Z])')
  if ($m.Success) { return @{ tipo = 'PRECIOS'; largo = $m.Length } }
  $m = [regex]::Match($r, '^AGOTAD[OA]S?(?![A-Z])')
  if ($m.Success) { return @{ tipo = 'AGOTADO'; largo = $m.Length } }
  $m = [regex]::Match($r, '^SIN +(?:ETIQUETAS?|PRECIOS?)(?![A-Z])')
  if ($m.Success) { return @{ tipo = 'SIN ETIQUETA'; largo = $m.Length } }
  return $null
}

function Segmentos([string]$texto, $sigConocidas) {
  $segs = New-Object Collections.ArrayList
  $act = $null
  $recorte = " :.,;-`t".ToCharArray()
  foreach ($linea in ($texto -split "`n")) {
    $o = ([regex]::Replace($linea, '[*_~`]', '')).Normalize([Text.NormalizationForm]::FormC).Trim()
    $n = Limpio $o
    if ($n.Length -ne $o.Length) { $o = $n }
    $nuevo = $null
    $m = $ReSeg.Match($n)
    if ($m.Success) {
      $sig = $m.Groups[1].Value
      $ri = $m.Groups[2].Index
      $r = $m.Groups[2].Value
      $conocida = $sigConocidas.ContainsKey($sig)
      # Siglas que no estan en el rutero: solo se aceptan si parecen de tienda (empiezan con Z o traen numero).
      $parece = $conocida -or ($sig -match '^Z' ) -or ($sig -match '\d')
      $t = TipoDe $r
      if ($t -and $parece) {
        $nuevo = @{ siglas = $sig; tipo = $t.tipo; extra = $o.Substring($ri + $t.largo).Trim($recorte); cuerpo = (New-Object Collections.ArrayList) }
      }
      elseif ($conocida -and $r.Trim()) {
        $nuevo = @{ siglas = $sig; tipo = 'REPORTE'; extra = $o.Substring($ri).Trim(); cuerpo = (New-Object Collections.ArrayList) }
      }
    }
    if (-not $nuevo) {
      $m2 = $RePasoInv.Match($n)
      if ($m2.Success -and $sigConocidas.ContainsKey($m2.Groups[2].Value)) {
        $nuevo = @{ siglas = $m2.Groups[2].Value; tipo = $m2.Groups[1].Value; extra = ''; cuerpo = (New-Object Collections.ArrayList) }
      }
    }
    if ($nuevo) { [void]$segs.Add($nuevo); $act = $nuevo }
    elseif ($act -and $o) { [void]$act.cuerpo.Add($o) }
  }
  return , $segs
}

# ---------------------------------------------------------------- Productos

$Paro = @{}
foreach ($w in 'A', 'DE', 'DEL', 'EL', 'LA', 'LOS', 'LAS', 'G', 'GR', 'GRS', 'KG', 'KGS', 'EN', 'Y', 'CON', 'PRECIO', 'PRECIOS', 'MENUDEO', 'MAYOREO', 'MEN', 'MAY', 'PZA', 'PZ', 'PIEZA', 'KILO', 'BULTO', 'ESTA', 'NO', 'HAY', 'SE', 'AGOTO', 'AGOTADO', 'AGOTADA', 'ETIQUETA', 'SIN', 'TIENE') { $Paro[$w] = 1 }
$Tamanos = '250', '300', '500', '600', '900'

function Fichas([string]$n) {
  $r = New-Object Collections.ArrayList
  foreach ($w in ($n -split '[^A-Z0-9]+')) { if ($w -and -not $Paro.ContainsKey($w)) { [void]$r.Add($w) } }
  return , $r
}

function FichaIgual([string]$a, [string]$b) {
  if ($a -eq $b) { return $true }
  if ($a.Length -ge 4 -and $b.Length -ge 4) { return ($a.StartsWith($b) -or $b.StartsWith($a)) }
  return $false
}

# Busca el producto de la guia por nombre. Si dos productos quedan igual de cerca, no adivina.
function PorNombre([string]$n, $guiaFichas) {
  $q = [regex]::Replace($n, '\$\s*\d+(?:[.,]\d+)?|\d+[.,]\d+', ' ')
  $fq = New-Object Collections.ArrayList
  $letras = 0
  foreach ($w in (Fichas $q)) {
    if ($w -match '^\d+$') { if ($Tamanos -contains $w) { [void]$fq.Add($w) } }
    elseif ($w.Length -ge 3) { [void]$fq.Add($w); $letras++ }
  }
  if ($letras -eq 0) { return $null }
  $mejor = $null; $mejorExtra = 999; $empate = $false
  foreach ($g in $guiaFichas) {
    $ok = $true
    foreach ($w in $fq) {
      $hit = $false
      foreach ($pw in $g.fichas) { if (FichaIgual $w $pw) { $hit = $true; break } }
      if (-not $hit) { $ok = $false; break }
    }
    if (-not $ok) { continue }
    $extra = $g.fichas.Count - $fq.Count
    if ($extra -lt $mejorExtra) { $mejor = $g.codigo; $mejorExtra = $extra; $empate = $false }
    elseif ($extra -eq $mejorExtra) { $empate = $true }
  }
  if ($empate) { return $null }
  return $mejor
}

# Un renglon de PRECIOS: codigo, menudeo y mayoreo (9900504 14.80 13.00). Devuelve $null si no habla de un producto.
function LineaProducto([string]$orig, $guia, $guiaFichas) {
  $n = (Limpio $orig).Trim()
  if (-not $n) { return $null }
  $codigo = $null; $nota = ''
  $resto = $n
  $m = [regex]::Match($n, '(?<!\d)(\d{7})(?!\d)')
  if ($m.Success) {
    $codigo = $m.Groups[1].Value
    $resto = $n.Remove($m.Index, $m.Length)
    if (-not $guia.ContainsKey($codigo)) { $nota = U 'C\u00f3digo que no est\u00e1 en la gu\u00eda.' }
  }
  elseif ($n -match 'SINALOA') { $codigo = 'ARROZ SINALOA'; $nota = U 'Sin c\u00f3digo en el mensaje: arroz a granel.' }
  else {
    $c = PorNombre $n $guiaFichas
    if ($c) { $codigo = $c; $nota = U 'Sin c\u00f3digo en el mensaje: se asign\u00f3 por el nombre.' }
  }
  $r2 = [regex]::Replace($resto, '(?<![\d.,])\d+(?:[.,]\d+)?\s*(?:KGS?|KILOS?|GRS?|GRAMOS?|G|ML|LTS?|L|PZAS?|PZ|PIEZAS?)(?![A-Z0-9])', ' ')
  $r2 = [regex]::Replace($r2, '(?<!\d)7\s*SEMILLAS', ' ')
  $men = $null; $may = $null; $pos = 0
  foreach ($x in [regex]::Matches($r2, '(?<![\d.,])(\d{1,5}(?:[.,]\d{1,2})?)(?!\d)')) {
    $val = [decimal]::Parse($x.Groups[1].Value.Replace(',', '.'), $Inv)
    $etq = $r2.Substring($pos, $x.Index - $pos)
    $pos = $x.Index + $x.Length
    if ($etq -match '(?<![A-Z])MAY(?:OREO)?(?![A-Z])') { if ($null -eq $may) { $may = $val } }
    elseif ($etq -match '(?<![A-Z])MEN(?:UDEO)?(?![A-Z])') { if ($null -eq $men) { $men = $val } }
    elseif ($null -eq $men) { $men = $val }
    elseif ($null -eq $may) { $may = $val }
  }
  if ($null -eq $codigo) {
    if ($null -eq $men -and $null -eq $may) { return $null }
    $codigo = Recorte $n 40
    $nota = U 'Producto que no se reconoce en la gu\u00eda.'
  }
  elseif ($null -eq $men -and $null -eq $may) {
    $nota = ($nota + ' ' + (U 'El mensaje no trae precio.')).Trim()
  }
  return @{ codigo = $codigo; men = $men; may = $may; nota = $nota }
}

# Codigos de un mensaje de AGOTADO o SIN ETIQUETA. Devuelve una lista de @{codigo; analisis}.
function ProductosFaltantes($lineas, $guia, $guiaFichas) {
  $res = New-Object Collections.ArrayList
  foreach ($l in $lineas) {
    $n = (Limpio $l).Trim()
    if (-not $n) { continue }
    $cods = [regex]::Matches($n, '(?<!\d)(\d{7})(?!\d)')
    if ($cods.Count -gt 0) {
      foreach ($c in $cods) {
        $an = ''
        if (-not $guia.ContainsKey($c.Groups[1].Value)) { $an = U 'C\u00f3digo que no est\u00e1 en la gu\u00eda.' }
        [void]$res.Add(@{ codigo = $c.Groups[1].Value; analisis = $an })
      }
      continue
    }
    foreach ($parte in ($n -split ',|;| Y ')) {
      $p = $parte.Trim()
      if ($p -notmatch '[A-Z]{3}') { continue }
      $c = $null
      if ($p -match 'SINALOA') { $c = 'ARROZ SINALOA' } else { $c = PorNombre $p $guiaFichas }
      if ($c) { [void]$res.Add(@{ codigo = $c; analisis = (U 'Sin c\u00f3digo en el mensaje: se asign\u00f3 por el nombre.') }) }
      else { [void]$res.Add(@{ codigo = ''; analisis = ((U 'Producto que no se reconoce en la gu\u00eda: ') + $p.ToLowerInvariant()) }) }
    }
  }
  return , $res
}

function Categoria([string]$n) {
  if ($n -match 'CADUC|VENCID') { return 'CADUCIDAD' }
  if ($n -match 'PLAGA|GORGOJO|PALOMILLA|BICHO|ROEDOR|RATON') { return 'PLAGA' }
  if ($n -match 'DANAD|ROTO|ROTA|MALTRAT|MOJAD|ABIERT') { return (U 'PRODUCTO DA\u00d1ADO') }
  if ($n -match 'COMPETENCIA|OTRA MARCA') { return 'COMPETENCIA' }
  if ($n -match 'CERRAD|INVENTARIO') { return 'TIENDA CERRADA' }
  if ($n -match 'PEDIDO|SURT|NO HA LLEGADO|NO LLEGO|SIN EXISTENCIA|BODEGA') { return 'SURTIDO' }
  if ($n -match 'EXHIB|ESPACIO|ANAQUEL|TARIMA|ISLA|CABECERA|ACOMOD') { return (U 'EXHIBICI\u00d3N') }
  if ($n -match 'ETIQUETA|PRECIADOR|PRECIO') { return 'PRECIOS Y ETIQUETAS' }
  if ($n -match 'ENCARGAD|GERENTE|PERSONAL|NO ME DEJ|NO PERMIT|ACCESO') { return 'TIENDA' }
  return 'OTRO'
}

# ---------------------------------------------------------------- Quien manda cada mensaje

$Ruido = @{}
foreach ($w in 'ZORRO', 'PROMOTOR', 'PROMOTORA', 'PROMOTORIA', 'LIDER', 'EQUIPO', 'NORTE', 'SUR', 'TIENDA', 'DEL', 'LOS', 'LAS', 'ABARROTERO', 'GRUPO') { $Ruido[$w] = 1 }

function FichasNombre([string]$s) {
  $r = New-Object Collections.ArrayList
  foreach ($w in ((ClaveNombre $s) -split ' ')) {
    if ($w.Length -ge 3 -and -not $Ruido.ContainsKey($w) -and $w -notmatch '^\d+$') { [void]$r.Add($w) }
  }
  return , $r
}

# El nombre con que aparece cada remitente depende del telefono que exporta el chat.
# Orden: lista de remitentes ya conocidos, nombre igual al del rutero, nombre parecido, tiendas que reporta.
function ResolverRemitentes($uso, $db, $sigProm, $avisos) {
  $cand = New-Object Collections.ArrayList
  $vistos = @{}
  foreach ($r in $db['rutero']) { $p = [string]$r[3]; if ($p -and -not $vistos.ContainsKey($p)) { $vistos[$p] = 1; [void]$cand.Add($p) } }
  foreach ($p in $db['config']['lideres']) { if (-not $vistos.ContainsKey($p)) { $vistos[$p] = 1; [void]$cand.Add([string]$p) } }
  $alias = $db['remitentes']
  $mapa = @{}
  foreach ($rem in @($uso.Keys)) {
    $k = ClaveNombre $rem
    if ($alias.ContainsKey($k)) { $mapa[$rem] = [string]$alias[$k]; continue }
    $hit = $null; $como = ''
    foreach ($p in $cand) { if ((ClaveNombre $p) -eq $k) { $hit = $p; break } }
    if ($hit) { $mapa[$rem] = $hit; continue }

    $fr = FichasNombre $rem
    $mejor = $null; $punt = 0; $empate = $false
    foreach ($p in $cand) {
      $fp = FichasNombre $p
      $n = 0
      foreach ($w in $fr) { if ($fp -contains $w) { $n++ } }
      if ($n -gt $punt) { $mejor = $p; $punt = $n; $empate = $false }
      elseif ($n -eq $punt -and $n -gt 0) { $empate = $true }
    }
    if ($mejor -and -not $empate -and ($punt -ge 2 -or $punt -eq $fr.Count)) { $hit = $mejor; $como = 'por el nombre' }
    else {
      $cuenta = @{}; $tot = 0
      foreach ($s in @($uso[$rem].sig.Keys)) {
        if ($sigProm.ContainsKey($s) -and $sigProm[$s].Count -gt 0) {
          foreach ($p in $sigProm[$s]) { $cuenta[$p] = [int]$cuenta[$p] + $uso[$rem].sig[$s] }
          $tot += $uso[$rem].sig[$s]
        }
      }
      $top = $null
      foreach ($p in @($cuenta.Keys)) { if ($null -eq $top -or $cuenta[$p] -gt $cuenta[$top]) { $top = $p } }
      if ($top -and $cuenta[$top] -ge 3 -and $cuenta[$top] -ge (0.6 * $tot)) { $hit = $top; $como = 'por las tiendas que reporta' }
    }
    if ($hit) {
      $alias[$k] = $hit
      $mapa[$rem] = $hit
      [void]$avisos.Add("Remitente '$rem' se tom" + (U '\u00f3') + " como $hit ($como).")
    }
    else {
      $mapa[$rem] = $k
      [void]$avisos.Add("Remitente sin identificar: '$rem' ($($uso[$rem].total) mensajes con captura).")
    }
  }
  return $mapa
}

# ---------------------------------------------------------------- Cargar

function Visita($vis, [string]$fecha, [string]$siglas, [string]$prom) {
  $k = "$fecha|$siglas|$prom"
  if (-not $vis.ContainsKey($k)) {
    $vis[$k] = @{ fecha = $fecha; siglas = $siglas; promotor = $prom; entrada = $null; salida = $null; antes = $null; despues = $null; ok = $false; fotosEntrada = 0; notas = (New-Object Collections.ArrayList) }
  }
  return $vis[$k]
}

function AgregaPrecios($lineas, $m, [string]$siglas, [string]$prom, $guia, $guiaFichas, $nPre) {
  $n = 0
  $orig = Recorte $m.texto 300
  foreach ($l in $lineas) {
    $p = LineaProducto $l $guia $guiaFichas
    if ($null -eq $p) { continue }
    [void]$nPre.Add(@($m.fecha, $m.hora, $siglas, $prom, $p.codigo, $p.men, $p.may, $orig, $p.nota))
    $n++
  }
  return $n
}

function AgregaFaltantes([string]$tipo, $lineas, $m, [string]$siglas, [string]$prom, $guia, $guiaFichas, $nFal) {
  $n = 0
  $orig = Recorte $m.texto 300
  foreach ($p in (ProductosFaltantes $lineas $guia $guiaFichas)) {
    [void]$nFal.Add(@($m.fecha, $m.hora, $siglas, $prom, $tipo, $p.codigo, $orig, $p.analisis, ''))
    $n++
  }
  return $n
}

function Cargar([string[]]$rutas) {
  if (-not $rutas -or $rutas.Count -eq 0) { throw 'Falta la ruta del ZIP: base.ps1 cargar "C:\ruta\Chat de WhatsApp.zip"' }
  $db = AbrirBase
  foreach ($k in 'rutero', 'precios', 'visitas', 'faltantes', 'bitacora') { $db[$k] = Lista $db[$k] }

  foreach ($ruta in $rutas) {
    $ruta = (Resolve-Path -LiteralPath $ruta).Path
    $chat = LeerChat $ruta
    $msgs = Mensajes $chat.texto
    if ($msgs.Count -eq 0) { throw "No se encontraron mensajes de WhatsApp en $($chat.nombre)" }
    $avisos = New-Object Collections.ArrayList

    $guia = @{}
    $guiaFichas = New-Object Collections.ArrayList
    foreach ($g in $db['guia']) {
      $guia[[string]$g[0]] = $g
      [void]$guiaFichas.Add(@{ codigo = [string]$g[0]; fichas = (Fichas (Limpio ([string]$g[3]))) })
    }
    $sigProm = @{}
    foreach ($r in $db['rutero']) {
      $s = [string]$r[0]
      if (-not $sigProm.ContainsKey($s)) { $sigProm[$s] = New-Object Collections.ArrayList }
      if ($r[3]) { [void]$sigProm[$s].Add([string]$r[3]) }
    }

    # Pase 1: partir cada mensaje y contar que tiendas reporta cada remitente
    $uso = @{}
    $conCaptura = 0
    foreach ($m in $msgs) {
      if (-not $m.remitente) { continue }
      $m.segs = Segmentos $m.texto $sigProm
      if ($m.segs.Count -eq 0) { continue }
      $conCaptura++
      if (-not $uso.ContainsKey($m.remitente)) { $uso[$m.remitente] = @{ total = 0; sig = @{} } }
      $u = $uso[$m.remitente]
      $u.total++
      foreach ($s in $m.segs) { $u.sig[$s.siglas] = [int]$u.sig[$s.siglas] + 1 }
    }
    $mapa = ResolverRemitentes $uso $db $sigProm $avisos

    # Pase 2: armar visitas, precios y faltantes
    $vis = @{}
    $nPre = New-Object Collections.ArrayList
    $nFal = New-Object Collections.ArrayList
    $est = @{}
    foreach ($m in $msgs) {
      $rem = $m.remitente
      if (-not $rem -or -not $mapa.ContainsKey($rem)) { continue }
      $prom = $mapa[$rem]
      if (-not $est.ContainsKey($rem)) { $est[$rem] = @{ ev = (New-Object Collections.ArrayList); cap = $null; capDt = $null } }
      $e = $est[$rem]

      if ($m.segs.Count -eq 0) {
        if ($m.fotos -gt 0) {
          # Foto sin texto: se reparte al final, con el paso mas cercano del mismo promotor
          [void]$e.ev.Add(@{ tipo = 'foto'; dt = $m.dt; fotos = $m.fotos })
        }
        elseif ($m.texto -and $e.cap -and ($m.dt - $e.capDt).TotalMinutes -le 10) {
          # Renglones de producto mandados aparte, despues de un PRECIOS, AGOTADO o SIN ETIQUETA
          $lin = @($m.texto -split "`n" | Where-Object { $_.Trim() })
          $todos = $true
          foreach ($l in $lin) { if ($l -notmatch '^\D{0,3}\d{7}(?!\d)') { $todos = $false; break } }
          if ($todos -and $lin.Count -gt 0) {
            if ($e.cap.tipo -eq 'PRECIOS') { [void](AgregaPrecios $lin $m $e.cap.siglas $prom $guia $guiaFichas $nPre) }
            else { [void](AgregaFaltantes $e.cap.tipo $lin $m $e.cap.siglas $prom $guia $guiaFichas $nFal) }
            $e.capDt = $m.dt
          }
        }
        continue
      }

      $fotos = $m.fotos
      foreach ($s in $m.segs) {
        $lineas = New-Object Collections.ArrayList
        if ($s.extra) { [void]$lineas.Add($s.extra) }
        foreach ($l in $s.cuerpo) { [void]$lineas.Add($l) }

        if ($s.tipo -eq 'REPORTE') {
          $txt = ($lineas -join ' / ')
          [void]$nFal.Add(@($m.fecha, $m.hora, $s.siglas, $prom, 'REPORTE', '', (Recorte $txt 500), '', (Categoria (Limpio $txt))))
          [void]$e.ev.Add(@{ tipo = 'otro'; dt = $m.dt }); $e.cap = $null
          continue
        }

        $v = Visita $vis $m.fecha $s.siglas $prom
        switch ($s.tipo) {
          'ENTRADA' {
            if (-not $v.entrada -or $m.hora -lt $v.entrada) { $v.entrada = $m.hora }
            $v.fotosEntrada += $fotos
            [void]$e.ev.Add(@{ tipo = 'paso'; dt = $m.dt; v = $v; campo = 'fotosEntrada'; propias = $fotos })
            $fotos = 0; $e.cap = $null
          }
          { $_ -eq 'ANTES' -or $_ -eq 'DESPUES' } {
            $campo = 'antes'; if ($s.tipo -eq 'DESPUES') { $campo = 'despues' }
            $v[$campo] = [int]$v[$campo] + $fotos
            [void]$e.ev.Add(@{ tipo = 'paso'; dt = $m.dt; v = $v; campo = $campo; propias = $fotos })
            $fotos = 0; $e.cap = $null
          }
          'SALIDA' {
            if (-not $v.salida -or $m.hora -gt $v.salida) { $v.salida = $m.hora }
            [void]$e.ev.Add(@{ tipo = 'otro'; dt = $m.dt }); $e.cap = $null
          }
          'PRECIOS OK' {
            $v.ok = $true
            [void]$e.ev.Add(@{ tipo = 'otro'; dt = $m.dt }); $e.cap = $null
          }
          'PRECIOS' {
            $n = AgregaPrecios $lineas $m $s.siglas $prom $guia $guiaFichas $nPre
            if ($n -eq 0 -and $lineas.Count -gt 0) {
              [void]$v.notas.Add('PRECIOS sin productos que se puedan leer.')
              [void]$avisos.Add("$($m.fecha) $($m.hora) $($s.siglas): PRECIOS sin productos que se puedan leer.")
            }
            [void]$e.ev.Add(@{ tipo = 'otro'; dt = $m.dt })
            $e.cap = @{ tipo = 'PRECIOS'; siglas = $s.siglas }; $e.capDt = $m.dt
          }
          default {
            $n = AgregaFaltantes $s.tipo $lineas $m $s.siglas $prom $guia $guiaFichas $nFal
            if ($n -eq 0 -and $lineas.Count -gt 0) {
              [void]$avisos.Add("$($m.fecha) $($m.hora) $($s.siglas): $($s.tipo) sin productos que se puedan leer.")
            }
            [void]$e.ev.Add(@{ tipo = 'otro'; dt = $m.dt })
            $e.cap = @{ tipo = $s.tipo; siglas = $s.siglas }; $e.capDt = $m.dt
          }
        }
      }
    }

    # Fotos sin texto. Cada una va con el paso mas cercano del mismo promotor: el anterior
    # (hasta 15 min; 3 si es la ENTRADA) o el siguiente (hasta 3 min, si llego sin foto propia).
    # Un PRECIOS, AGOTADO, SALIDA o reporte en medio corta la busqueda.
    foreach ($rem in @($est.Keys)) {
      $ev = $est[$rem].ev
      for ($i = 0; $i -lt $ev.Count; $i++) {
        $f = $ev[$i]
        if ($f.tipo -ne 'foto') { continue }
        $ant = $null; $sig = $null
        for ($j = $i - 1; $j -ge 0; $j--) { if ($ev[$j].tipo -ne 'foto') { if ($ev[$j].tipo -eq 'paso') { $ant = $ev[$j] }; break } }
        for ($j = $i + 1; $j -lt $ev.Count; $j++) { if ($ev[$j].tipo -ne 'foto') { if ($ev[$j].tipo -eq 'paso') { $sig = $ev[$j] }; break } }
        $da = $null; $ds = $null
        if ($ant) {
          $x = ($f.dt - $ant.dt).TotalMinutes
          $lim = 15; if ($ant.campo -eq 'fotosEntrada') { $lim = 3 }
          if ($x -ge 0 -and $x -le $lim) { $da = $x }
        }
        if ($sig -and $sig.propias -eq 0) {
          $x = ($sig.dt - $f.dt).TotalMinutes
          if ($x -ge 0 -and $x -le 3) { $ds = $x }
        }
        $dest = $null
        if ($null -ne $da -and $null -ne $ds) { if ($ds -lt $da) { $dest = $sig } else { $dest = $ant } }
        elseif ($null -ne $da) { $dest = $ant }
        elseif ($null -ne $ds) { $dest = $sig }
        if ($dest) { $dest.v[$dest.campo] = [int]$dest.v[$dest.campo] + $f.fotos }
      }
    }

    # Remitentes que antes quedaron sin identificar y ahora tienen nombre
    foreach ($k in @($db['remitentes'].Keys)) {
      $nombre = [string]$db['remitentes'][$k]
      foreach ($t in 'precios', 'faltantes') { foreach ($r in $db[$t]) { if ($r[3] -eq $k) { $r[3] = $nombre } } }
      foreach ($r in $db['visitas']) { if ($r[2] -eq $k) { $r[2] = $nombre } }
    }

    # Mezclar con la base. Los chats se exportan completos cada vez: lo ya cargado no se duplica.
    $idx = @{}
    foreach ($r in $db['precios']) { $idx[($r[0..4] -join '|')] = 1 }
    $sumPre = 0
    foreach ($r in $nPre) {
      $k = $r[0..4] -join '|'
      if ($idx.ContainsKey($k)) { continue }
      $idx[$k] = 1; [void]$db['precios'].Add($r); $sumPre++
    }
    $idx = @{}
    foreach ($r in $db['faltantes']) { $k = $r[0..5] -join '|'; if (-not $r[5]) { $k += '|' + $r[6] }; $idx[$k] = 1 }
    $sumFal = 0
    foreach ($r in $nFal) {
      $k = $r[0..5] -join '|'; if (-not $r[5]) { $k += '|' + $r[6] }
      if ($idx.ContainsKey($k)) { continue }
      $idx[$k] = 1; [void]$db['faltantes'].Add($r); $sumFal++
    }
    $ivis = @{}
    foreach ($r in $db['visitas']) { $ivis["$($r[0])|$($r[1])|$($r[2])"] = $r }
    $sumVis = 0
    foreach ($k in @($vis.Keys)) {
      $v = $vis[$k]
      if ($ivis.ContainsKey($k)) {
        $r = $ivis[$k]
        if ($v.entrada -and (-not $r[3] -or $v.entrada -lt $r[3])) { $r[3] = $v.entrada }
        if ($v.salida -and (-not $r[4] -or $v.salida -gt $r[4])) { $r[4] = $v.salida }
        if ($null -ne $v.antes -and ($null -eq $r[5] -or $v.antes -gt $r[5])) { $r[5] = $v.antes }
        if ($null -ne $v.despues -and ($null -eq $r[6] -or $v.despues -gt $r[6])) { $r[6] = $v.despues }
        if ($v.ok) { $r[8] = $true }
      }
      else {
        $r = @($v.fecha, $v.siglas, $v.promotor, $v.entrada, $v.salida, $v.antes, $v.despues, 0, $v.ok, 0, 0, ($v.notas -join ' '))
        [void]$db['visitas'].Add($r); $ivis[$k] = $r; $sumVis++
      }
    }
    # Conteos por visita, siempre a partir de las tablas
    $cp = @{}; $ca = @{}; $cs = @{}
    foreach ($r in $db['precios']) { $k = "$($r[0])|$($r[2])|$($r[3])"; $cp[$k] = [int]$cp[$k] + 1 }
    foreach ($r in $db['faltantes']) {
      $k = "$($r[0])|$($r[2])|$($r[3])"
      if ($r[4] -eq 'AGOTADO') { $ca[$k] = [int]$ca[$k] + 1 } elseif ($r[4] -eq 'SIN ETIQUETA') { $cs[$k] = [int]$cs[$k] + 1 }
    }
    foreach ($r in $db['visitas']) {
      $k = "$($r[0])|$($r[1])|$($r[2])"
      $r[7] = [int]$cp[$k]; $r[9] = [int]$ca[$k]; $r[10] = [int]$cs[$k]
    }

    # Siglas que no estan en el rutero
    $nuevas = @{}
    foreach ($r in $db['visitas']) { if (-not $sigProm.ContainsKey([string]$r[1])) { $nuevas[[string]$r[1]] = 1 } }
    foreach ($r in $db['faltantes']) { if (-not $sigProm.ContainsKey([string]$r[2])) { $nuevas[[string]$r[2]] = 1 } }
    foreach ($s in @($nuevas.Keys)) {
      [void]$db['rutero'].Add(@($s, '', '', '', ''))
      [void]$avisos.Add("Siglas nuevas que no estaban en el rutero: $s.")
    }

    $desde = $msgs[0].fecha; $hasta = $msgs[0].fecha
    foreach ($m in $msgs) { if ($m.fecha -lt $desde) { $desde = $m.fecha }; if ($m.fecha -gt $hasta) { $hasta = $m.fecha } }
    [void]$db['bitacora'].Add(@((Get-Date).ToString('yyyy-MM-dd HH:mm', $Inv), $chat.nombre, $desde, $hasta, $sumPre, $sumVis, $sumFal, ($avisos -join ' ')))

    Write-Host ''
    Write-Host "Archivo: $($chat.nombre)"
    Write-Host "  Mensajes: $($msgs.Count) del $desde al $hasta; $conCaptura con captura."
    Write-Host "  Nuevo en la base: $sumPre precios, $sumVis visitas, $sumFal faltantes y reportes."
    foreach ($a in $avisos) { Write-Host "  Aviso: $a" }
  }

  GuardarBase $db
  Write-Host ''
  Write-Host "Base guardada: $Base"
  Write-Host "Total: $($db['precios'].Count) precios, $($db['visitas'].Count) visitas, $($db['faltantes'].Count) faltantes y reportes."
}

# ---------------------------------------------------------------- Acciones

switch ($Accion.ToLowerInvariant()) {
  'cargar' { Cargar $Entradas }
  'estado' {
    $db = AbrirBase
    Write-Host "Base: $Base"
    Write-Host "Actualizada: $($db['actualizado'])"
    Write-Host "Guia: $(@($db['guia']).Count) productos. Rutero: $(@($db['rutero']).Count) filas."
    Write-Host "Capturas: $(@($db['precios']).Count) precios, $(@($db['visitas']).Count) visitas, $(@($db['faltantes']).Count) faltantes y reportes."
    Write-Host "Cargas: $(@($db['bitacora']).Count)"
    foreach ($b in $db['bitacora']) { Write-Host "  $($b[0])  $($b[1])  $($b[2]) a $($b[3])  +$($b[4]) precios, +$($b[5]) visitas, +$($b[6]) faltantes" }
    foreach ($k in @($db['remitentes'].Keys)) { Write-Host "  Remitente: $k = $($db['remitentes'][$k])" }
  }
  'abrir' {
    $db = AbrirBase
    New-Item -ItemType Directory -Force $Privado | Out-Null
    [IO.File]::WriteAllText($RutaJson, (AJson $db), $Utf8)
    Write-Host "Copia legible en $RutaJson. Despues de editarla: base.ps1 guardar"
  }
  'guardar' {
    if (-not (Test-Path -LiteralPath $RutaJson)) { throw "No existe $RutaJson" }
    $db = (Ser).DeserializeObject([IO.File]::ReadAllText($RutaJson, $Utf8))
    $sobre = LeerSobre
    if ($null -ne $sobre) { $script:Sal = [Convert]::FromBase64String($sobre['sal']) }
    GuardarBase $db
    Write-Host "Base guardada: $Base"
    Write-Host "Guia: $(@($db['guia']).Count) productos. Rutero: $(@($db['rutero']).Count) filas. Capturas: $(@($db['precios']).Count) precios, $(@($db['visitas']).Count) visitas, $(@($db['faltantes']).Count) faltantes y reportes."
  }
  'clave' {
    $db = AbrirBase
    if (-not $Nueva) { $Nueva = Read-Host 'Clave nueva (minimo 12 caracteres)' }
    $Nueva = $Nueva.Trim()
    if ($Nueva.Length -lt 12) { throw 'La clave debe tener al menos 12 caracteres.' }
    New-Item -ItemType Directory -Force $Privado | Out-Null
    [IO.File]::WriteAllText($RutaClave, $Nueva, $Utf8)
    $Clave = $null
    $script:Sal = $null
    GuardarBase $db
    Write-Host 'Clave cambiada. Falta publicar (base.ps1 publicar) y avisar a las areas.'
  }
  'publicar' {
    git -C $Raiz add -A
    git -C $Raiz commit -m ("Actualiza la base " + (Get-Date).ToString('yyyy-MM-dd HH:mm', $Inv))
    git -C $Raiz push
  }
  default {
    Write-Host 'Uso:'
    Write-Host '  base.ps1 cargar <chat.zip> [otro.zip ...]'
    Write-Host '  base.ps1 estado | abrir | guardar | clave | publicar'
  }
}
