# Base de datos madre del chequeo de precios por WhatsApp.
#
# Este archivo va SOLO EN ASCII (Windows PowerShell 5.1 lee mal los acentos de un
# archivo sin BOM). Los textos con acento se escriben como U('exhibici\u00f3n').
#
#   base.ps1 cargar <chat.zip> [otro.zip ...]   lee los chats y agrega las capturas a la base
#   base.ps1 estado                             cuenta lo que hay en la base
#   base.ps1 abrir                              deja una copia legible en privado\base.json
#   base.ps1 guardar                            cifra privado\base.json y lo deja como la base
#   base.ps1 clave [-Nueva <clave> | -Nueva auto]   cambia la clave de la pagina ("auto" genera una y no la muestra)
#   base.ps1 llaves                             lista el registro de llaves con sus vencimientos (sin secretos)
#   base.ps1 comparativa <datos.json>           agrega una ficha de calidad-precio con sus fotos (ver AgregarComparativa)
#   base.ps1 publicar                           sube los cambios a GitHub
#
# Opciones de prueba:  -Base <otra base.js>  -Clave <otra clave>  -Json <otra copia legible>
#                      -Ignorados <archivo>  escribe ahi los mensajes con texto que la carga no uso
param(
  [Parameter(Position = 0)][string]$Accion = 'ayuda',
  [Parameter(Position = 1, ValueFromRemainingArguments = $true)][string[]]$Entradas,
  [string]$Base,
  [string]$Clave,
  [string]$Nueva,
  [string]$Json,
  [string]$Ignorados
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
$script:BaseReal = -not $PSBoundParameters.ContainsKey('Base')

# La pagina puede guardar el rutero directo en GitHub. Antes de tocar la base real se trae lo publicado,
# para no pisar un cambio hecho desde la pagina.
function Sincronizar {
  if (-not $script:BaseReal) { return }
  if (-not (Test-Path -LiteralPath (Join-Path $Raiz '.git'))) { return }
  if (-not (git -C $Raiz remote)) { return }
  git -C $Raiz pull --ff-only --quiet
  if ($LASTEXITCODE -ne 0) { throw 'No se pudo traer la version publicada (git pull). Revisa la conexion, o si hay cambios locales sin publicar en datos\base.js.' }
}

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

function Azar([int]$n) {
  $b = New-Object byte[] $n
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  $rng.GetBytes($b)
  $rng.Dispose()
  return , $b
}

# Clave al azar: 20 caracteres en cinco grupos (unos 99 bits), sin letras ni cifras que se confundan.
# La base cifrada es publica y cualquiera puede probar claves contra ella sin limite de intentos, asi que la
# clave tiene que ser larga.
function NuevaClave {
  $abc = 'abcdefghjkmnpqrstuvwxyz23456789'
  $s = New-Object Text.StringBuilder
  while ($s.Length -lt 20) {
    foreach ($x in (Azar 40)) { if ($x -lt 248 -and $s.Length -lt 20) { [void]$s.Append($abc[$x % 31]) } }
  }
  $t = $s.ToString()
  return (($t.Substring(0, 4), $t.Substring(4, 4), $t.Substring(8, 4), $t.Substring(12, 4), $t.Substring(16, 4)) -join '-')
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

# Precios, agotados y sin etiqueta de cada visita: siempre se cuentan de las tablas, tambien tras editar a mano.
function Recontar($db) {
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
}

# El sobre cifrado (el mismo formato para la base y para el archivo de promotores): comprime, cifra y firma
# un texto JSON con llaves ya derivadas (64 bytes).
function Sobre([byte[]]$ll, [string]$salB64, [int]$iter, [string]$json, [string]$ahora) {
  $plano = Comprimir ($Utf8.GetBytes($json))
  $aes = [System.Security.Cryptography.Aes]::Create()
  $aes.Mode = [System.Security.Cryptography.CipherMode]::CBC
  $aes.Padding = [System.Security.Cryptography.PaddingMode]::PKCS7
  $aes.Key = (Sub $ll 0 32)
  $aes.GenerateIV()
  $iv = $aes.IV
  $datos = $aes.CreateEncryptor().TransformFinalBlock($plano, 0, $plano.Length)
  $aes.Dispose()
  $mac = Firma (Sub $ll 32 32) $iv $datos
  return '{"v":1,"kdf":"PBKDF2-SHA256","cifrado":"AES-256-CBC+HMAC-SHA256","compresion":"gzip","iter":' + $iter +
  ',"sal":"' + $salB64 + '","iv":"' + [Convert]::ToBase64String($iv) +
  '","mac":"' + [Convert]::ToBase64String($mac) + '","actualizado":"' + $ahora +
  '","datos":"' + [Convert]::ToBase64String($datos) + '"}'
}

# La clave de acceso en el registro de llaves (config.llaves): se anota si falta; con $renueva se agrega la
# fecha de hoy a sus renovaciones. El registro guarda solo nombres y fechas.
function RegistroAcceso($db, [bool]$renueva) {
  $cfg = $db['config']
  if ($null -eq $cfg) { return }
  $hoy = (Get-Date).ToString('yyyy-MM-dd', $Inv)
  $lista = New-Object Collections.ArrayList
  if ($cfg.ContainsKey('llaves') -and $null -ne $cfg['llaves']) { foreach ($x in $cfg['llaves']) { [void]$lista.Add($x) } }
  $e = $null
  foreach ($x in $lista) { if ([string]$x['id'] -eq 'acceso') { $e = $x } }
  if ($null -eq $e) {
    $creada = $hoy
    if ($script:BaseReal -and -not $renueva -and (Test-Path -LiteralPath $RutaClave)) { $creada = (Get-Item -LiteralPath $RutaClave).LastWriteTime.ToString('yyyy-MM-dd', $Inv) }
    $e = New-Object 'Collections.Generic.Dictionary[string,object]'
    $e['id'] = 'acceso'; $e['tipo'] = 'acceso'; $e['nombre'] = ('Clave de acceso de la p' + [char]0xE1 + 'gina')
    $e['creada'] = $creada; $e['vence'] = ''; $e['renovaciones'] = @(); $e['retirada'] = ''
    [void]$lista.Add($e)
  }
  elseif ($renueva) { $e['renovaciones'] = @($e['renovaciones']) + $hoy }
  $cfg['llaves'] = $lista.ToArray()
}

function GuardarBase($db) {
  $ahora = (Get-Date).ToString('yyyy-MM-ddTHH:mm:ss', $Inv)
  $db['actualizado'] = $ahora
  Recontar $db
  RegistroAcceso $db $false
  if ($null -eq $script:Sal) { $script:Sal = Azar 16 }
  $ll = Derivar (LeerClave) $script:Sal $ITER
  $sobre = Sobre $ll ([Convert]::ToBase64String($script:Sal)) $ITER (AJson $db) $ahora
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
$ReOmitido = New-Object regex '(?i)<(?:Multimedia omitido|Media omitted)>|<?\b(?:imagen|foto|video|v\u00eddeo) omitid[oa]\b>?|<?\b(?:image|video) omitted\b>?'
$ReOmitidoOtro = '(?i)<?\b(?:audio|sticker|GIF|documento|contacto|ubicaci\u00f3n) omitid[oa]\b>?|<?\b(?:audio|sticker|GIF|document) omitted\b>?|<Mensaje de [a\u00e1]lbum>|\[Reenviado\]'
$ReEditado = '(?i)<(?:Se edit\u00f3 este mensaje|This message was edited)\.?>'
$ReEliminado = '(?i)^<?(?:Se elimin\u00f3 este mensaje|Eliminaste este mensaje|This message was deleted|You deleted this message)\.?>?$'
# Foto con sello de ubicacion (TimeMark): es evidencia de llegada o salida, no foto de anaquel.
$ReLiga = New-Object regex '(?i)Ubicaci\S{1,2}n y verificaci\S{1,2}n:?|https?://\S+'
$ExtFoto = 'jpg', 'jpeg', 'png', 'webp', 'heic', 'mp4', 'mov', '3gp'

function EsFoto([string]$nombre) {
  $n = $nombre.Trim()
  if ($n -match '^STK') { return $false }
  if ($n -match '\.(\w{2,5})$') { return ($ExtFoto -contains $Matches[1].ToLowerInvariant()) }
  return $false
}

# Acepta el ZIP del chat (trae un .txt adentro) o el .txt suelto. No extrae nada a disco.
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
  $ingles = $false
  foreach ($l in ($texto -split "`r?`n")) {
    $m = $ReCab.Match($l)
    if ($m.Success) {
      if (-not $ingles -and $l -cmatch '\d [AP]M[\] ]') { $ingles = $true }
      $act = @{
        a = [int]$m.Groups[1].Value; b = [int]$m.Groups[2].Value; y = [int]$m.Groups[3].Value
        h = [int]$m.Groups[4].Value; mi = [int]$m.Groups[5].Value; s = [int]('0' + $m.Groups[6].Value)
        ap = $m.Groups[7].Value.ToUpperInvariant(); resto = $m.Groups[8].Value
      }
      [void]$crudos.Add($act)
    }
    elseif ($null -ne $act) { $act.resto = $act.resto + "`n" + $l }
  }
  # dia/mes o mes/dia: lo decide el propio chat; si no alcanza, "AM/PM" a la inglesa quiere decir mes/dia
  $hayA = $false; $hayB = $false
  foreach ($c in $crudos) { if ($c.a -gt 12) { $hayA = $true }; if ($c.b -gt 12) { $hayB = $true } }
  $dmy = $true
  if (-not $hayA -and ($hayB -or $ingles)) { $dmy = $false }

  $res = New-Object Collections.ArrayList
  foreach ($c in $crudos) {
    $d = $c.a; $mo = $c.b
    if (-not $dmy) { $d = $c.b; $mo = $c.a }
    $y = $c.y; if ($y -lt 100) { $y += 2000 }
    $h = $c.h
    if ($c.ap -eq 'P' -and $h -lt 12) { $h += 12 } elseif ($c.ap -eq 'A' -and $h -eq 12) { $h = 0 }
    try { $dt = New-Object DateTime($y, $mo, $d, $h, $c.mi, $c.s) } catch { continue }
    $o = @{ dt = $dt; fecha = $dt.ToString('yyyy-MM-dd', $Inv); hora = $dt.ToString('HH:mm', $Inv); remitente = $null; texto = ''; fotos = 0; sello = $false; segs = $null }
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
      $txt = [regex]::Replace($txt, $ReEditado, '')
      if ($txt -match 'timemark') { $o.sello = $true }
      $txt = ($ReLiga.Replace($txt, ' ')).Trim()
      if ($txt -match $ReEliminado) { $txt = ''; $f = 0 }
      $o.remitente = ($rem -replace '^~\s*', '').Trim()
      $o.texto = $txt
      $o.fotos = $f
    }
    [void]$res.Add($o)
  }
  return , $res
}

# ---------------------------------------------------------------- Tiendas

# Indice del rutero: siglas, formas cortas (C47, Z-C47 -> ZCA) y nombres ("zorro Tulyehualco" -> ZTY).
function IndiceTiendas($rutero, $config) {
  $Tie = @{ sig = @{}; alias = @{}; nombres = @{}; prom = @{} }
  $dup = @{}
  foreach ($r in $rutero) {
    $s = [string]$r[0]
    $Tie.sig[$s] = 1
    if (-not $Tie.prom.ContainsKey($s)) { $Tie.prom[$s] = New-Object Collections.ArrayList }
    if ($r[3]) { [void]$Tie.prom[$s].Add([string]$r[3]) }
    $n = ClaveNombre ([string]$r[1])
    if ($n -and $n -ne 'POR CONFIRMAR') {
      if ($Tie.nombres.ContainsKey($n) -and $Tie.nombres[$n] -ne $s) { $dup[$n] = 1 } else { $Tie.nombres[$n] = $s }
      if ($n -match '^CENTRAL ([A-Z0-9]{2,4})$') { $Tie.alias[$Matches[1]] = $s; $Tie.alias['Z' + $Matches[1]] = $s }
    }
  }
  foreach ($n in @($dup.Keys)) { $Tie.nombres.Remove($n) }
  # config.alias: otras siglas o nombres con que escriben una tienda del rutero (ZSU -> PSU, "VILLADA 2" -> ZVI)
  if ($config -and $config.ContainsKey('alias')) {
    foreach ($k in @($config['alias'].Keys)) {
      $Tie.alias[[string]$k] = [string]$config['alias'][$k]
      $nk = ClaveNombre ([string]$k)
      if ($nk) { $Tie.nombres[$nk] = [string]$config['alias'][$k] }
    }
  }
  return $Tie
}

$ReRefPre = New-Object regex '^(?:(?:A|AL|EN|DE|DEL)\s+)?(?:(?:ZORRO|TIENDA|SUCURSAL|SUC)[.:]?\s+)?'
$ReRefTok = New-Object regex '^([A-Z0-9]{1,4}(?:-[A-Z0-9]{1,3})?)(?![A-Z0-9])'

# Lee una tienda al principio de $t (texto ya en mayusculas sin acentos). Devuelve @{siglas; largo; nueva} o $null.
function RefTienda([string]$t, $Tie, [bool]$conNombre) {
  $p = $ReRefPre.Match($t).Length
  $r = $t.Substring($p)
  $m = $ReRefTok.Match($r)
  if ($m.Success) {
    $tok = $m.Groups[1].Value.Replace('-', '')
    if ($Tie.sig.ContainsKey($tok)) { return @{ siglas = $tok; largo = $p + $m.Length; nueva = $false } }
    if ($Tie.alias.ContainsKey($tok)) { return @{ siglas = [string]$Tie.alias[$tok]; largo = $p + $m.Length; nueva = $false } }
    # Siglas que no estan en el rutero: solo si parecen de tienda (Z y dos caracteres)
    if ($tok -match '^Z[A-Z0-9]{2}$') { return @{ siglas = $tok; largo = $p + $m.Length; nueva = $true } }
  }
  if ($conNombre) {
    $pal = [regex]::Matches($r, '[A-Z0-9]+')
    for ($k = [Math]::Min(4, $pal.Count); $k -ge 1; $k--) {
      $partes = New-Object Collections.ArrayList
      for ($j = 0; $j -lt $k; $j++) { [void]$partes.Add($pal[$j].Value) }
      $nom = $partes -join ' '
      if ($Tie.nombres.ContainsKey($nom)) {
        $ult = $pal[$k - 1]
        return @{ siglas = [string]$Tie.nombres[$nom]; largo = $p + $ult.Index + $ult.Length; nueva = $false }
      }
    }
  }
  return $null
}

# ---------------------------------------------------------------- Entender cada mensaje
# Seis pasos: ENTRADA, ANTES, DESPUES, PRECIOS (o CHEQUEO), FALTANTES (o AGOTADO / SIN ETIQUETA) y SALIDA.
# Los promotores ponen las siglas antes o despues de la palabra, o en un renglon aparte.
# Un mensaje con siglas del rutero y sin ninguna de esas palabras es un REPORTE.

function TipoDe([string]$r) {
  $m = [regex]::Match($r, '^(?:PRECIOS?|CHEQUEO)[^A-Z0-9]*(?:OK|BIEN|CORRECTOS?|EN RANGO|SIN CAMBIOS?)(?![A-Z])')
  if ($m.Success) { return @{ tipo = 'PRECIOS OK'; largo = $m.Length } }
  # "Antes y despues" en un solo mensaje (una foto con los dos lados): vale para los dos pasos
  $m = [regex]::Match($r, '^ANTES Y DESPUES(?![A-Z])')
  if ($m.Success) { return @{ tipo = 'AMBOS'; largo = $m.Length } }
  # "sntes", "anres": la palabra del paso con una tecla de junto; sola en el mensaje no puede ser un reporte
  $m = [regex]::Match($r, '^(ENTRADA|ENTRANDO|SALIDA|SALIENDO|ANTES|DESPUES|SNTES|ANRES|ANTRS|DESPUEA|DESPIES|DEAPUES)(?![A-Z])')
  if ($m.Success) {
    $t = $m.Groups[1].Value
    if ($t -eq 'ENTRANDO') { $t = 'ENTRADA' } elseif ($t -eq 'SALIENDO') { $t = 'SALIDA' }
    elseif ($t -match '^(?:SNTES|ANRES|ANTRS)$') { $t = 'ANTES' } elseif ($t -match '^(?:DESPUEA|DESPIES|DEAPUES)$') { $t = 'DESPUES' }
    return @{ tipo = $t; largo = $m.Length }
  }
  $m = [regex]::Match($r, '^(?:PRECIOS?|CHEQUEO(?: DE PRECIOS?)?)(?![A-Z])')
  if ($m.Success) { return @{ tipo = 'PRECIOS'; largo = $m.Length } }
  $m = [regex]::Match($r, '^(?:PRODUCTOS? )?SIN +(?:ETIQUETAS?|PRECIOS?)(?![A-Z])')
  if ($m.Success) { return @{ tipo = 'SIN ETIQUETA'; largo = $m.Length } }
  # "Faltantes" es como los promotores llaman a lo agotado
  $m = [regex]::Match($r, '^(?:PRODUCTOS? )?(?:FALTANTES?|FALTA TES?|AGOTAD[OA]S?)(?: O POR AGOTARSE)?(?![A-Z])')
  if ($m.Success) { return @{ tipo = 'AGOTADO'; largo = $m.Length } }
  # "ZTL. Calidad. 9201816": comparativa de calidad-precio contra otra marca (ver FichasCalidad)
  $m = [regex]::Match($r, '^CALIDAD(?![A-Z])')
  if ($m.Success) { return @{ tipo = 'CALIDAD'; largo = $m.Length } }
  $m = [regex]::Match($r, '^REPORTE(?![A-Z])')
  if ($m.Success) { return @{ tipo = 'REPORTE'; largo = $m.Length } }
  return $null
}

# ---------------------------------------------------------------- Chequeo de precios en la competencia
# Cadenas que se revisan: el nombre que se guarda y como se reconoce en el texto (mayusculas, sin acentos).
# Los promotores escriben "Precios Scorpion Xochimilco", "Precios el xalapeno" o "ZTL XALAPENO PRECIOS" y debajo
# la lista: codigo de la guia o nombre del producto, y uno o dos precios (menudeo y mayoreo).
$Cadenas = @(
  @{ nombre = ('Xalape' + [char]0xF1 + 'o'); re = '(?<![A-Z])[XJ]ALAPENOS?(?![A-Z])' },
  @{ nombre = 'Scorpion'; re = '(?<![A-Z])E?SCORPIONS?(?![A-Z])' },
  @{ nombre = 'Tiendas 3B'; re = '(?<![A-Z0-9])3 ?B(?![A-Z0-9])' },
  @{ nombre = 'Tiendas Neto'; re = '(?<![A-Z])NETO(?![A-Z])' }
)
$EvMinusculas = [Text.RegularExpressions.MatchEvaluator] { param($m) $m.Value.ToLowerInvariant() }
$EvBlancos = [Text.RegularExpressions.MatchEvaluator] { param($m) (' ' * $m.Length) }

# "CHALCO TEJONES 2" -> "Chalco Tejones 2"
function TituloDe([string]$t) {
  $t = ($t -replace '\s+', ' ').Trim()
  if (-not $t) { return '' }
  $r = $Inv.TextInfo.ToTitleCase($t.ToLowerInvariant())
  return [regex]::Replace($r, '(?<= )(De|Del|La|Las|Los|El|Y)(?= )', $EvMinusculas)
}

# Renglon que nombra una cadena de la competencia. Devuelve $null o @{ cadena; sucursal; siglas; clase }:
# clase 'lista' = encabezado de una lista de precios; 'paso' = entrada o salida de ese chequeo (dice donde fue).
function LineaCompetencia([string]$n, $Tie) {
  if ($n.Length -gt 90 -or $n -match '(?<![A-Z])REPORTE(?![A-Z])') { return $null }
  $cad = $null
  foreach ($c in $Cadenas) { if ($n -match $c.re) { $cad = $c; break } }
  if (-not $cad) { return $null }
  $t = $n
  $siglas = ''
  $p = $ReIni.Match($t).Length
  $ref = RefTienda $t.Substring($p) $Tie $false
  if ($ref -and -not $ref.nueva) { $siglas = $ref.siglas; $t = $t.Substring($p + $ref.largo) }
  $paso = ($t -match '(?<![A-Z])(ENTRADA|ENTRDA|ENTRANDO|SALIDA|SALIENDO)(?![A-Z])')
  $lista = ($t -match '(?<![A-Z])(PRECIOS?|CHEQUEO)(?![A-Z])')
  if (-not $paso -and -not $lista) { return $null }
  $s = [regex]::Replace($t, $cad.re, ' ')
  $s = [regex]::Replace($s, '(?<![A-Z])(?:CHEQUEO(?: DE)? PRECIOS?|ENTRADA|ENTRDA|ENTRANDO|SALIDA|SALIENDO|CHEQUEO|PRECIOS?|COMPETENCIA|TIENDAS?|SUCURSAL|SUC|VS|CONTRA)(?![A-Z])', ' ')
  $s = ([regex]::Replace($s, '[^A-Z0-9 ]+', ' ') -replace '\s+', ' ').Trim()
  # "Precios ZSV vs xalapeno": las siglas de la tienda de Zorro van en medio del renglon, no al principio
  if (-not $siglas -and $s) {
    $queda = New-Object Collections.ArrayList
    foreach ($w in ($s -split ' ')) {
      if (-not $siglas -and $w -match '^[A-Z][A-Z0-9]{2}$' -and $Tie.sig.ContainsKey($w)) { $siglas = $w } else { [void]$queda.Add($w) }
    }
    $s = ($queda -join ' ')
  }
  while ($s -match '^(?:DE|DEL|EL|LA|LAS|LOS|EN|A|AL) ') { $s = $s.Substring($s.IndexOf(' ') + 1) }
  while ($s -match ' (?:DE|DEL|EL|LA|LAS|LOS|EN|A|AL)$') { $s = $s.Substring(0, $s.LastIndexOf(' ')) }
  if ($s -match '^(?:DE|DEL|EL|LA|LAS|LOS|EN|A|AL)$') { $s = '' }
  # "Una disculpa, no di mi salida de tiendas 3B": es un comentario, no el nombre de una sucursal
  if ($s -match '(?<![A-Z])(?:NO|MI|YA|UNA|UN|ME|SE|QUE|POR|PARA|CON|VOY|DISCULPA|DISCULPEN)(?![A-Z])') { return $null }
  # Lo que sobra es el nombre de la sucursal ("Chalco Tejones 2"). Si sobra una frase, el renglon es un comentario.
  $max = 4
  if ($siglas) { $max = 2 }
  if ($s -and ($s -split ' ').Count -gt $max) { return $null }
  $clase = 'lista'
  if ($paso) { $clase = 'paso' }
  return @{ cadena = $cad.nombre; sucursal = (TituloDe $s); siglas = $siglas; clase = $clase }
}

$ReIni = New-Object regex '^[^A-Z0-9]*(?:SUC(?:URSAL)?[.:]?\s+)?'
$RePegado = New-Object regex '^([^A-Z0-9]*)([A-Z][A-Z0-9]{2})(ENTRADA|ENTRANDO|ANTES|DESPUES|SALIDA|SALIENDO|PRECIOS?|FALTANTES?)(?![A-Z])'
$ReSep = New-Object regex '^[\s:.,;\-]*'
$RePasoMedio = New-Object regex '(?<![A-Z])(ENTRADA|ENTRANDO|SALIDA|SALIENDO)\s+'

# Clasifica un renglon: 'seg' (empieza una captura), 'tienda' (solo siglas), 'clave' (solo la palabra) o $null.
function AnalizaLinea([string]$n, [string]$o, $Tie) {
  # 1. La tienda va primero: "ZVM Antes", "ZAT. Precios", "Suc. ZAT: se reviso..."
  $p = $ReIni.Match($n).Length
  $ref = RefTienda $n.Substring($p) $Tie $false
  if ($ref) {
    $q = $p + $ref.largo
    $q += $ReSep.Match($n.Substring($q)).Length
    $r = $n.Substring($q)
    if (-not $r) {
      if (-not $ref.nueva) { return @{ clase = 'tienda'; siglas = $ref.siglas } }
    }
    else {
      $t = TipoDe $r
      if ($t) {
        $q2 = $q + $t.largo
        $q2 += $ReSep.Match($n.Substring($q2)).Length
        return @{ clase = 'seg'; siglas = $ref.siglas; tipo = $t.tipo; extra = $o.Substring($q2).Trim() }
      }
      if (-not $ref.nueva) { return @{ clase = 'seg'; siglas = $ref.siglas; tipo = 'REPORTE'; extra = $o.Substring($q).Trim() } }
    }
  }
  # 2. La palabra va primero: "Entrada ZAT", "Faltantes ZFX", "Salida zorro Tulyehualco", o sola: "Precios"
  $p0 = ([regex]::Match($n, '^[^A-Z0-9]*')).Length
  $t = TipoDe $n.Substring($p0)
  if ($t -and $t.tipo -ne 'REPORTE') {
    $q = $p0 + $t.largo
    $q += $ReSep.Match($n.Substring($q)).Length
    $r = $n.Substring($q)
    $captura = ($t.tipo -eq 'PRECIOS' -or $t.tipo -eq 'AGOTADO' -or $t.tipo -eq 'SIN ETIQUETA' -or $t.tipo -eq 'CALIDAD')
    if (-not $r) {
      return @{ clase = 'clave'; tipo = $t.tipo; extra = ''; paso = (-not $captura -and $t.tipo -ne 'PRECIOS OK') }
    }
    else {
      $ref = RefTienda $r $Tie $true
      if ($ref) {
        $q2 = $q + $ref.largo
        $q2 += $ReSep.Match($n.Substring($q2)).Length
        return @{ clase = 'seg'; siglas = $ref.siglas; tipo = $t.tipo; extra = $o.Substring($q2).Trim() }
      }
      if ($captura -and $r -match '^\d{6,9}(?!\d)') { return @{ clase = 'clave'; tipo = $t.tipo; extra = $o.Substring($q).Trim() } }
    }
  }
  # 3. Entrada o salida a media frase: "regreso de comida y ENTRADA ZC-47"
  foreach ($m in $RePasoMedio.Matches($n)) {
    $ref = RefTienda $n.Substring($m.Index + $m.Length) $Tie $true
    if ($ref) {
      $tipo = 'ENTRADA'
      if ($m.Groups[1].Value -match '^SAL') { $tipo = 'SALIDA' }
      return @{ clase = 'seg'; siglas = $ref.siglas; tipo = $tipo; extra = '' }
    }
  }
  return $null
}

# $sigRem: tienda de la ultima captura del remitente (para un "Precios" o "Faltantes" mandado sin siglas).
# $sigPaso: tienda que el remitente acaba de mandar sola ("ZGE" y en otro mensaje "Entrada").
# $sigEnt: tienda a la que el remitente acaba de dar ENTRADA (para un "Antes" mandado sin siglas).
# Deja en $script:TiendaSola las siglas cuando el mensaje fue solo una tienda.
# Lo de la competencia va aparte: $script:Competencia (listas de precios de otra cadena, con sus renglones) y
# $script:CompPasos (entradas y salidas de esos chequeos). No son capturas de una tienda del rutero.
function Segmentos([string]$texto, $Tie, [string]$sigRem, [string]$sigPaso, [string]$sigEnt) {
  $script:TiendaSola = $null
  $script:Competencia = New-Object Collections.ArrayList
  $script:CompPasos = New-Object Collections.ArrayList
  $segs = New-Object Collections.ArrayList
  $act = $null; $ctx = $null; $espera = $false
  foreach ($linea in ($texto -split "`n")) {
    $o = ([regex]::Replace($linea, '[*_~`]', '')).Normalize([Text.NormalizationForm]::FormC).Trim()
    if (-not $o) { continue }
    $n = Limpio $o
    if ($n.Length -ne $o.Length) { $o = $n }
    $pg = $RePegado.Match($n)   # "ZE3ANTES"
    if ($pg.Success -and $Tie.sig.ContainsKey($pg.Groups[2].Value)) {
      $i = $pg.Groups[3].Index
      $n = $n.Insert($i, ' '); $o = $o.Insert($i, ' ')
    }
    $a = AnalizaLinea $n $o $Tie
    $lc = LineaCompetencia $n $Tie
    # Un paso o una captura de una tienda del rutero que solo menciona a la otra cadena sigue siendo de esa tienda
    # ("Salida ZTL, voy al xalapeno"). "ZTL XALAPENO PRECIOS" y "ZTL precios xalapeno" si son la lista de la cadena.
    if ($lc -and $a -and $a.clase -eq 'seg' -and ($lc.clase -eq 'paso' -or ($a.tipo -ne 'REPORTE' -and $a.tipo -ne 'PRECIOS'))) { $lc = $null }
    if ($lc) {
      if ($lc.clase -eq 'lista') {
        $act = @{ siglas = $lc.siglas; tipo = 'COMPETENCIA'; cadena = $lc.cadena; sucursal = $lc.sucursal; extra = ''; cuerpo = (New-Object Collections.ArrayList) }
        [void]$script:Competencia.Add($act)
      }
      else { [void]$script:CompPasos.Add($lc); $act = $null }
      $espera = $false
      continue
    }
    # "Chequeo de precio neto valle de Chalco" y, en otro mensaje, "Precios chequeo de precios" con la lista:
    # la lista es de la cadena que ese remitente acaba de anunciar ($script:CompReciente).
    if ($script:CompReciente -and -not $act -and $segs.Count -eq 0 -and -not $ctx -and $n -match 'PRECIO|CHEQUEO' -and $n -match '^[^A-Z0-9]*(?:(?:LISTA|PRECIOS?|CHEQUEO|DE|LOS)[^A-Z0-9]*)+$') {
      $act = @{ siglas = ''; tipo = 'COMPETENCIA'; cadena = $script:CompReciente.cadena; sucursal = $script:CompReciente.suc; extra = ''; cuerpo = (New-Object Collections.ArrayList) }
      [void]$script:Competencia.Add($act); $espera = $false
      continue
    }
    if ($a -and $a.clase -eq 'seg') {
      $act = @{ siglas = $a.siglas; tipo = $a.tipo; extra = $a.extra; cuerpo = (New-Object Collections.ArrayList) }
      [void]$segs.Add($act); $ctx = $a.siglas; $espera = $false
      continue
    }
    if ($a -and $a.clase -eq 'tienda') { $ctx = $a.siglas; $act = $null; $espera = $true; continue }
    if ($a -and $a.clase -eq 'clave') {
      $s = $ctx
      if (-not $s) {
        if ($a.paso) { $s = $sigPaso; if (-not $s -and $a.tipo -eq 'ANTES') { $s = $sigEnt } }
        else { $s = $sigRem }
      }
      if ($s) {
        $act = @{ siglas = $s; tipo = $a.tipo; extra = $a.extra; cuerpo = (New-Object Collections.ArrayList) }
        [void]$segs.Add($act); $espera = $false
        continue
      }
    }
    if ($act) { [void]$act.cuerpo.Add($o) }
    elseif ($espera -and $n -match '[A-Z]{4}') {
      # "ZH2" y en el renglon siguiente un texto libre: reporte de esa tienda
      $act = @{ siglas = $ctx; tipo = 'REPORTE'; extra = $o; cuerpo = (New-Object Collections.ArrayList) }
      [void]$segs.Add($act); $espera = $false
    }
  }
  if ($segs.Count -eq 0 -and $ctx) { $script:TiendaSola = $ctx }
  return , $segs
}

# ---------------------------------------------------------------- Productos

$Paro = @{}
foreach ($w in 'A', 'DE', 'DEL', 'EL', 'LA', 'LOS', 'LAS', 'EN', 'Y', 'CON', 'PRECIO', 'PRECIOS', 'MENUDEO', 'MAYOREO', 'MEN', 'MAY', 'PZA', 'PZ', 'PIEZA', 'KILO', 'KILOS', 'BULTO', 'ESTA', 'NO', 'HAY', 'SE', 'AGOTO', 'AGOTADO', 'AGOTADA', 'ETIQUETA', 'SIN', 'TIENE', 'S', 'REF', 'REFERENCIA', 'PRODUCTO', '7') { $Paro[$w] = 1 }
$Tamanos = '250', '300', '500', '600', '900'

# Palabras de un nombre de producto. Los tamanos quedan como una sola ficha: "900 gr" -> 900G, "5 kilos" -> 5KG.
function Fichas([string]$n) {
  $t = $n -replace 'AGRANEL', 'A GRANEL'
  $t = [regex]::Replace($t, '(?<![A-Z0-9])(\d+)\s*(?:KGS?|KILOS?|K)(?![A-Z0-9])', ' ${1}KG ')
  $t = [regex]::Replace($t, '(?<![A-Z0-9])(\d+)\s*(?:GRS?|GRAMOS?|G)(?![A-Z0-9])', ' ${1}G ')
  $r = New-Object Collections.ArrayList
  foreach ($w in ($t -split '[^A-Z0-9]+')) { if ($w -and -not $Paro.ContainsKey($w)) { [void]$r.Add($w) } }
  return , $r
}

function FichaIgual([string]$a, [string]$b) {
  if ($a -eq $b) { return $true }
  if ($a -match '^\d' -or $b -match '^\d') { return $false }
  if ($a.Length -ge 4 -and $b.Length -ge 4 -and ($a.StartsWith($b) -or $b.StartsWith($a))) { return $true }
  # garbanzo / garbanza
  if ($a.Length -ge 6 -and $a.Length -eq $b.Length -and $a.Substring(0, $a.Length - 1) -eq $b.Substring(0, $b.Length - 1)) { return $true }
  return $false
}

function IndiceGuia($guia) {
  $l = New-Object Collections.ArrayList
  foreach ($g in $guia.Values) {
    $f = Fichas (Limpio ([string]$g[3]))
    $tam = $false
    foreach ($w in $f) { if ($w -match '^\d+(KG|G)$') { $tam = $true } }
    [void]$l.Add(@{ codigo = [string]$g[0]; fichas = $f; tam = $tam; granel = ($f -contains 'GRANEL') })
  }
  return , $l
}

# Busca el producto de la guia por nombre. Si dos productos quedan igual de cerca, no adivina.
# Un producto de paquete (con tamano) solo se acepta si el mensaje dice el tamano.
function PorNombre([string]$n, $guiaFichas) {
  $q = [regex]::Replace($n, '\$\s*\d+(?:[.,]\d+)?|\d+[.,]\d+', ' ')
  $fq = New-Object Collections.ArrayList
  $letras = 0; $tam = $false
  foreach ($w in (Fichas $q)) {
    if ($w -match '^\d+(KG|G)$') { [void]$fq.Add($w); $tam = $true }
    elseif ($w -match '^\d+$') { if ($Tamanos -contains $w) { [void]$fq.Add($w + 'G'); $tam = $true } }
    elseif ($w.Length -ge 3) { [void]$fq.Add($w); $letras++ }
  }
  if ($letras -eq 0) { return $null }
  $mejor = $null; $mejorExtra = 999; $empate = $false
  foreach ($g in $guiaFichas) {
    if ($g.tam -and -not $g.granel -and -not $tam) { continue }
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

# Codigos de la guia a un digito de distancia (uno cambiado, uno de mas o uno de menos).
function Parecidos([string]$c, $guia) {
  $r = New-Object Collections.ArrayList
  foreach ($g in $guia.Keys) {
    if ($g -notmatch '^\d+$') { continue }
    $d = $g.Length - $c.Length
    if ($d -eq 0) {
      $dif = 0
      for ($i = 0; $i -lt $g.Length; $i++) { if ($g[$i] -ne $c[$i]) { $dif++; if ($dif -gt 1) { break } } }
      if ($dif -eq 1) { [void]$r.Add($g) }
    }
    elseif ($d -eq 1 -or $d -eq -1) {
      $largo = $g; $corto = $c
      if ($d -eq -1) { $largo = $c; $corto = $g }
      for ($i = 0; $i -lt $largo.Length; $i++) { if ($largo.Remove($i, 1) -eq $corto) { [void]$r.Add($g); break } }
    }
  }
  return , $r
}

# Codigo mal tecleado: se corrige solo si hay un unico codigo parecido y, cuando hay precio,
# el precio cabe en ese producto (entre la mitad del minimo y el doble del maximo).
function CorrigeCodigo([string]$c, $guia, $men, $may, $enMensaje) {
  # config.codigos: un codigo que alguien teclea mal una y otra vez ("9205049" por 9205040)
  if ($script:AliasCod -and $script:AliasCod.ContainsKey($c) -and $guia.ContainsKey([string]$script:AliasCod[$c])) { return [string]$script:AliasCod[$c] }
  # Un producto no va dos veces en la misma lista: los codigos que ya vienen en el mensaje no son candidatos
  $cand = New-Object Collections.ArrayList
  foreach ($g in (Parecidos $c $guia)) { if (-not ($enMensaje -and $enMensaje.ContainsKey($g))) { [void]$cand.Add($g) } }
  if ($cand.Count -eq 0) { return $null }
  $vals = New-Object Collections.ArrayList
  if ($null -ne $men) { [void]$vals.Add($men) }
  if ($null -ne $may) { [void]$vals.Add($may) }
  if ($vals.Count -eq 0) {
    if ($cand.Count -eq 1) { return $cand[0] }
    return $null
  }
  $ok = New-Object Collections.ArrayList
  foreach ($g in $cand) {
    $min = $guia[$g][5]; $max = $guia[$g][6]
    if ($null -eq $min -and $null -eq $max) { continue }
    $lo = $min; if ($null -eq $lo) { $lo = $max }
    $hi = $max; if ($null -eq $hi) { $hi = $min }
    $cabe = $true
    foreach ($v in $vals) { if ([double]$v -lt 0.5 * [double]$lo -or [double]$v -gt 2 * [double]$hi) { $cabe = $false } }
    if ($cabe) { [void]$ok.Add($g) }
  }
  if ($ok.Count -eq 1) { return $ok[0] }
  return $null
}

# Nombre de un producto que no se reconocio: el renglon sin precios ni "s/ref".
function NombreSuelto([string]$n) {
  $t = [regex]::Replace($n, '7\s*SEMILLAS', 'SIETESEMILLAS')
  $t = [regex]::Replace($t, 'S\s*/\s*REF\w*\.?|SIN\s*/?\s*REFERENCIA', ' ')
  $t = [regex]::Replace($t, '\$?\s*(?<![A-Z0-9])\d+(?:[.,]\d+)?(?![\d.,]|\s*(?:KGS?|KILOS?|GRS?|G)(?![A-Z]))', ' ')
  $t = $t.Replace('SIETESEMILLAS', '7 SEMILLAS')
  $t = ([regex]::Replace($t, '[^A-Z0-9 ]+', ' ') -replace '\s+', ' ').Trim()
  if (-not $t) { $t = $n }
  return (Recorte $t 40)
}

# Un renglon de PRECIOS: codigo, menudeo y mayoreo (9900504 14.80 13.00). Devuelve $null si no habla de un producto.
function LineaProducto([string]$orig, $guia, $guiaFichas, $enMensaje) {
  $n = (Limpio $orig).Trim()
  if (-not $n) { return $null }
  $escrito = $null
  $resto = $n
  $m = [regex]::Match($n, '(?<![\d.,$])(\d{7})(?!\d)')
  if (-not $m.Success) { $m = [regex]::Match($n, '(?<![\d.,$])(\d{6,9})(?!\d)') }
  if ($m.Success) { $escrito = $m.Groups[1].Value; $resto = $n.Remove($m.Index, $m.Length).Insert($m.Index, ' ') }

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

  $codigo = $null; $nota = ''
  if ($escrito) {
    if ($guia.ContainsKey($escrito)) { $codigo = $escrito }
    else {
      $c = CorrigeCodigo $escrito $guia $men $may $enMensaje
      if ($c) { $codigo = $c; $nota = (U 'C\u00f3digo corregido: el mensaje dice ') + $escrito + '.' }
      else { $codigo = $escrito; $nota = U 'C\u00f3digo que no est\u00e1 en la gu\u00eda.' }
    }
  }
  elseif ($n -match 'SINALOA') { $codigo = 'ARROZ SINALOA'; $nota = U 'Sin c\u00f3digo en el mensaje: arroz a granel.' }
  else {
    # config.productos: nombres con que escriben un producto ("AVENA EN OJUELA", "LENTEJA CHICA")
    $c = $null
    $ka = ClaveNombre (NombreSuelto $n)
    if ($script:AliasProd -and $ka -and $script:AliasProd.ContainsKey($ka)) { $c = [string]$script:AliasProd[$ka] }
    if (-not $c) { $c = PorNombre $n $guiaFichas }
    if ($c) { $codigo = $c; $nota = U 'Sin c\u00f3digo en el mensaje: se asign\u00f3 por el nombre.' }
    else {
      if ($null -eq $men -and $null -eq $may) { return $null }
      $codigo = NombreSuelto $n
      $nota = U 'Producto que no se reconoce en la gu\u00eda.'
    }
  }
  if ($null -eq $men -and $null -eq $may) { $nota = ($nota + ' ' + (U 'El mensaje no trae precio.')).Trim() }
  return @{ codigo = $codigo; men = $men; may = $may; nota = $nota }
}

# Productos de un mensaje de FALTANTES. Devuelve una lista de @{codigo; analisis}.
function ProductosFaltantes($lineas, $guia, $guiaFichas, $enMensaje) {
  $res = New-Object Collections.ArrayList
  foreach ($l in $lineas) {
    $n = (Limpio $l).Trim()
    if (-not $n) { continue }
    $cods = [regex]::Matches($n, '(?<![\d.,$])(\d{6,9})(?!\d)')
    if ($cods.Count -gt 0) {
      foreach ($c in $cods) {
        $e = $c.Groups[1].Value
        $cod = $e; $an = ''
        if (-not $guia.ContainsKey($e)) {
          $x = CorrigeCodigo $e $guia $null $null $enMensaje
          if ($x) { $cod = $x; $an = (U 'C\u00f3digo corregido: el mensaje dice ') + $e + '.' }
          else { $an = U 'C\u00f3digo que no est\u00e1 en la gu\u00eda.' }
        }
        [void]$res.Add(@{ codigo = $cod; analisis = $an })
      }
      continue
    }
    # "920/001": un codigo de siete cifras con una diagonal en lugar de un numero. Vale si hay un solo codigo de la
    # guia que coincida en las otras seis.
    $dg = [regex]::Match($n, '^\W*(\d{1,5}/\d{1,5})\W*$')
    if ($dg.Success -and $dg.Groups[1].Value.Length -eq 7) {
      $e = $dg.Groups[1].Value
      $pat = '^' + $e.Replace('/', '\d') + '$'
      $igual = @($guia.Keys | Where-Object { ([string]$_) -match $pat })
      if ($igual.Count -eq 1) {
        [void]$res.Add(@{ codigo = [string]$igual[0]; analisis = (U 'C\u00f3digo corregido: el mensaje dice ') + $e + '.' })
        continue
      }
    }
    # Una frase de trabajo pegada a la lista ("Se acomodo en pasillo, se llenaron anaqueles... y labor de venta")
    # no es un producto: va como reporte de esa tienda. El encabezado de una tabla ("Codigo | Producto"), tampoco.
    if ($n -match '(?<![A-Z])SE (?:LE )?(?:ACOMOD|LLEN|ATEND|LIMPI|REVIS|KILE|AYUD|APOY|REALIZ|DA ATENCION|DIO ATENCION|HIZO LABOR|HACE LABOR)|LABOR DE VENTA|ATENCION AL? CLIENTE') {
      [void]$res.Add(@{ codigo = ''; analisis = ''; reporte = ([string]$l).Trim() })
      continue
    }
    if ($n -match '^[^A-Z0-9]*(?:(?:CODIGO|PRODUCTO|ESTATUS|ESTADO|DESCRIPCION)[^A-Z0-9]*)+$') { continue }
    foreach ($parte in ($n -split ',|;| Y ')) {
      $p = $parte.Trim()
      if ($p -notmatch '[A-Z]{3}') { continue }
      $c = $null
      if ($p -match 'SINALOA') { $c = 'ARROZ SINALOA' } else { $c = PorNombre $p $guiaFichas }
      if (-not $c) {
        # config.productos: el nombre con que escriben un producto ("ARROZ BLANCO EL MILAGRO 900GR"). En una lista de
        # agotados solo vale si lleva a un codigo de la guia.
        $ka = ClaveNombre (NombreSuelto $p)
        if ($script:AliasProd -and $ka -and $script:AliasProd.ContainsKey($ka) -and $guia.ContainsKey([string]$script:AliasProd[$ka])) { $c = [string]$script:AliasProd[$ka] }
      }
      if ($c) { [void]$res.Add(@{ codigo = $c; analisis = (U 'Sin c\u00f3digo en el mensaje: se asign\u00f3 por el nombre.') }) }
      else { [void]$res.Add(@{ codigo = ''; analisis = ((U 'Producto que no se reconoce en la gu\u00eda: ') + (NombreSuelto $p).ToLowerInvariant()) }) }
    }
  }
  return , $res
}

function Categoria([string]$n) {
  if ($n -match 'PLAGA|GORGOJO|PALOMILLA|BICHO|ROEDOR|RATON' -and $n -notmatch 'SIN (PRESENCIA DE )?PLAGA|NO (EXISTA|HAYA?|HUBO|SE ENCONTRO|SE DETECT[AO]|TIENEN?|TENGAN?|TUVIERAN?) (PRESENCIA DE )?PLAGA|LIBRES? DE PLAGA') { return 'PLAGA' }
  if ($n -match 'CADUC|VENCID') { return 'CADUCIDAD' }
  if ($n -match 'DANAD|\bROT[OA]S?\b|MALTRAT|MOJAD|CON MOHO|CON LAMA|EN MAL ESTADO') { return (U 'PRODUCTO DA\u00d1ADO') }
  if ($n -match 'COMPETENCIA|OTRA MARCA|ALAZAN|XALAPENO|SCORPION') { return 'COMPETENCIA' }
  if ($n -match 'NO SE (ESTA )?DESPLAZA|DRENAR|LENTO MOVIMIENTO') { return (U 'ROTACI\u00d3N') }
  if ($n -match 'ESPACIOS? ADICIONAL|EXHIB|CABECERA|ISLA|TARIMA') { return (U 'EXHIBICI\u00d3N') }
  if ($n -match 'CERRAD') { return 'TIENDA CERRADA' }
  if ($n -match 'PEDIDO|SUGERIDO|SURT|CEDIS|NO HA LLEGADO|NO LLEGO|SIN EXISTENCIA|POCA MERCANCIA|INVENTARIO|AGOTAD|FALTANTE') { return 'SURTIDO' }
  if ($n -match 'ETIQUETA|PRECIADOR|PRECIO') { return 'PRECIOS Y ETIQUETAS' }
  if ($n -match 'GERENTE|GERENCIA|ENCARGAD|NO ME DEJ|NO PERMIT') { return 'TIENDA' }
  if ($n -match 'LLEN|ACOMOD|LABOR DE VENTA|ATENCION|LIMPI|KILE') { return 'TRABAJO EN TIENDA' }
  return 'OTRO'
}

# ---------------------------------------------------------------- Quien manda cada mensaje

$Ruido = @{}
foreach ($w in 'ZORRO', 'PROMOTOR', 'PROMOTORA', 'PROMOTORIA', 'AGENTE', 'LIDER', 'EQUIPO', 'NORTE', 'SUR', 'TIENDA', 'DEL', 'LOS', 'LAS', 'ABARROTERO', 'GRUPO') { $Ruido[$w] = 1 }

function FichasNombre([string]$s) {
  $r = New-Object Collections.ArrayList
  foreach ($w in ((ClaveNombre $s) -split ' ')) {
    if ($w.Length -ge 3 -and -not $Ruido.ContainsKey($w) -and $w -notmatch '^\d+$') { [void]$r.Add($w) }
  }
  return , $r
}

# El nombre con que aparece cada remitente depende del telefono que exporta el chat.
# Orden: lista de remitentes ya conocidos, nombre igual al del rutero, nombre parecido, tiendas que reporta.
function ResolverRemitentes($uso, $db, $Tie, $avisos) {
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
        if ($Tie.prom.ContainsKey($s) -and $Tie.prom[$s].Count -gt 0) {
          foreach ($p in $Tie.prom[$s]) { $cuenta[$p] = [int]$cuenta[$p] + $uso[$rem].sig[$s] }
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

# ---------------------------------------------------------------- Listas de la competencia y fichas de calidad

$ReCodigo = New-Object regex '(?<![\d.,$])\d{6,9}(?!\d)'
$ReTamano = New-Object regex '(?<![\d.,])\d+(?:[.,]\d+)?\s*(?:KGS?|KILOS?|GRS?|GRAMOS?|G|HR|PGR|ML|LTS?|L|PZAS?|PZ|PIEZAS?)(?![A-Z])'
$RePrecio = New-Object regex '(?<![\d.,])\d{1,5}(?:[.,]\d{1,2}|\.\s\d{2}(?!\d))?(?!\d)'

# El renglon con los codigos y los tamanos ("900 gr", "1kg") en blanco, sin mover lo demas de lugar:
# los numeros que quedan son precios.
function Mascara([string]$n) {
  $t = $ReCodigo.Replace($n, $EvBlancos)
  $t = $ReTamano.Replace($t, $EvBlancos)
  return [regex]::Replace($t, '(?<!\d)7\s*SEMILLAS', $EvBlancos)
}

function ValorPrecio([string]$s) { return [decimal]::Parse(($s -replace '\s', '').Replace(',', '.'), $Inv) }

# "SOS arroz tp Sinaloa rojo 1kg": un paquete de marca (gramos, o menos de 5 kg) no es el arroz Sinaloa a granel.
function EsPaquete([string]$n) {
  foreach ($x in [regex]::Matches($n, '(?<![\d.,])(\d+(?:[.,]\d+)?)\s*(KGS?|KILOS?|GRS?|GRAMOS?|G)(?![A-Z])')) {
    if ($x.Groups[2].Value -match '^G') { return $true }
    if ([double]::Parse($x.Groups[1].Value.Replace(',', '.'), $Inv) -lt 5) { return $true }
  }
  return $false
}

# El trozo de un renglon es solo el nombre de una cadena ("xalapeno", "el scorpion"): lo que sigue es su precio.
function EsNombreCadena([string]$n) {
  $k = ClaveNombre $n
  if (-not $k) { return $false }
  foreach ($c in $Cadenas) {
    if ($k -notmatch $c.re) { continue }
    $r = ([regex]::Replace($k, $c.re, ' ') -replace '(?<![A-Z])(?:EL|LA|EN|DE|DEL|VS|CONTRA|TIENDAS?)(?![A-Z])', ' ').Trim()
    if (-not $r) { return $true }
  }
  return $false
}

# Nombre de producto como lo escribieron, sin precios, codigo ni signos sueltos.
function NombreEscrito([string]$s) {
  $t = $ReCodigo.Replace($s, ' ')
  $t = ([regex]::Replace($t, '[\s.:,;$/\-]+$', '') -replace '^[\s.:,;$/\-]+', '' -replace '\s+', ' ').Trim()
  if ($t.Length -gt 1) { $t = $t.Substring(0, 1).ToUpperInvariant() + $t.Substring(1) }
  return (Recorte $t 70)
}

# Productos de una lista de precios de la competencia. Cada renglon trae el codigo de la guia o el nombre y uno
# o dos precios. Un nombre sin precio se une con el renglon de puros numeros que le sigue; dos productos en un
# renglon se separan. Devuelve @{ codigo ('' si no hay equivalente en la guia); producto; men; may; texto; nota }.
function ProductosCompetencia($lineas, $guia, $guiaFichas, $alias) {
  $res = New-Object Collections.ArrayList
  $ls = New-Object Collections.ArrayList
  foreach ($l in $lineas) {
    $o = ([regex]::Replace([string]$l, '[*_~`]', '')).Normalize([Text.NormalizationForm]::FormC).Trim()
    if (-not $o) { continue }
    $n = Limpio $o
    if ($n.Length -ne $o.Length) { $o = $n }
    if ($n -notmatch '[A-Z]{2}' -and $n -notmatch '\d{6,9}' -and $ls.Count -gt 0 -and -not $ls[$ls.Count - 1].conPrecio) {
      $u = $ls[$ls.Count - 1]
      $u.o = $u.o + ' ' + $o; $u.n = $u.n + ' ' + $n; $u.conPrecio = $true
      continue
    }
    [void]$ls.Add(@{ o = $o; n = $n; conPrecio = $RePrecio.IsMatch((Mascara $n)) })
  }
  $enMsg = @{}
  foreach ($x in $ls) { foreach ($c in $ReCodigo.Matches($x.n)) { if ($guia.ContainsKey($c.Value)) { $enMsg[$c.Value] = 1 } } }
  foreach ($x in $ls) {
    $mask = Mascara $x.n
    $ps = $RePrecio.Matches($mask)
    if ($ps.Count -eq 0) { continue }
    # trozos: [inicio, donde empieza su primer precio, fin, precios]
    $trozos = New-Object Collections.ArrayList
    $ini = 0; $fin = 0; $primero = -1
    $vals = New-Object Collections.ArrayList
    foreach ($p in $ps) {
      if ($vals.Count -gt 0) {
        $g = [regex]::Match($mask.Substring($fin, $p.Index - $fin), '[A-Z]{3}')
        if ($g.Success) {
          [void]$trozos.Add(@{ ini = $ini; precio = $primero; fin = $fin; vals = $vals })
          $ini = $fin + $g.Index; $primero = -1
          $vals = New-Object Collections.ArrayList
        }
      }
      if ($primero -lt 0) { $primero = $p.Index }
      [void]$vals.Add((ValorPrecio $p.Value))
      $fin = $p.Index + $p.Length
    }
    [void]$trozos.Add(@{ ini = $ini; precio = $primero; fin = $fin; vals = $vals })
    # "9200000 10.00 xalapeno 9.00": primero el precio de Zorro y, despues del nombre de la cadena, el de la cadena
    for ($i = 1; $i -lt $trozos.Count; $i++) {
      if ($trozos[$i - 1].omitir) { continue }
      if (EsNombreCadena (Mascara $x.n.Substring($trozos[$i].ini, $trozos[$i].precio - $trozos[$i].ini))) { $trozos[$i - 1].cadena = $trozos[$i]; $trozos[$i].omitir = $true }
    }
    foreach ($t in $trozos) {
      if ($t.omitir) { continue }
      $nn = $x.n.Substring($t.ini, $t.precio - $t.ini)
      $no = $x.o.Substring($t.ini, $t.precio - $t.ini)
      $men = $t.vals[0]; $may = $null
      if ($t.vals.Count -gt 1) { $may = $t.vals[1] }
      $zmen = $null; $zmay = $null; $finTexto = $t.fin
      if ($t.cadena) {
        $zmen = $men; $zmay = $may
        $men = $t.cadena.vals[0]; $may = $null
        if ($t.cadena.vals.Count -gt 1) { $may = $t.cadena.vals[1] }
        $finTexto = $t.cadena.fin
      }
      $cod = ''; $nota = ''
      $cm = $ReCodigo.Match($nn)
      $nombre = NombreEscrito $no
      if ($cm.Success) {
        $e = $cm.Value
        if ($guia.ContainsKey($e)) { $cod = $e }
        else {
          $c2 = CorrigeCodigo $e $guia $men $may $enMsg
          if ($c2) { $cod = $c2; $nota = 'C' + [char]0xF3 + 'digo corregido: el mensaje dice ' + $e + '.' }
          else { $nota = 'C' + [char]0xF3 + 'digo que no est' + [char]0xE1 + ' en la gu' + [char]0xED + 'a: ' + $e + '.'; if (-not $nombre) { $nombre = $e } }
        }
      }
      else {
        $k = ClaveNombre (Mascara $nn)
        if (-not $k) { continue }
        if ($alias -and $alias.ContainsKey($k)) { $cod = [string]$alias[$k] }
        elseif ($nn -match 'SINALOA' -and -not (EsPaquete $nn)) { $cod = 'ARROZ SINALOA' }
        else { $c3 = PorNombre $nn $guiaFichas; if ($c3) { $cod = $c3 } }
      }
      [void]$res.Add(@{ codigo = $cod; producto = $nombre; men = $men; may = $may; zmen = $zmen; zmay = $zmay; texto = (Recorte $x.o.Substring($t.ini, $finTexto - $t.ini) 120); nota = $nota })
    }
  }
  return , $res
}

# Renglones de la tabla "competencia": fecha, hora, cadena, sucursal, siglas (tienda de Zorro con la que se
# compara, si se sabe), promotor, codigo, producto como lo escribieron, menudeo, mayoreo, renglon original, nota.
function AgregaCompetencia($lineas, $m, [string]$cadena, [string]$suc, [string]$siglas, [string]$prom, $guia, $guiaFichas, $alias, $nComp, $nPre) {
  $filas = New-Object Collections.ArrayList
  foreach ($p in (ProductosCompetencia $lineas $guia $guiaFichas $alias)) {
    $r = @($m.fecha, $m.hora, $cadena, $suc, $siglas, $prom, $p.codigo, $p.producto, $p.men, $p.may, $p.texto, $p.nota)
    [void]$nComp.Add($r); [void]$filas.Add($r)
    # El renglon traia tambien el precio de Zorro ("9200000 10.00 xalapeno 9.00"): es una captura de esa tienda
    if ($null -ne $p.zmen -and $siglas -and $p.codigo -and $null -ne $nPre) {
      [void]$nPre.Add(@($m.fecha, $m.hora, $siglas, $prom, $p.codigo, $p.zmen, $p.zmay, (Recorte $m.texto 300), ('Precio de Zorro tomado de la comparaci' + [char]0xF3 + 'n con ' + $cadena + '.')))
    }
  }
  return , $filas
}

function ClaveCompetencia($r) { return (($r[0..2] -join '|') + '|' + $r[5] + '|' + $r[6] + '|' + $r[7] + '|' + (TextoNum $r[8]) + '|' + (TextoNum $r[9])) }

# Mensaje de CALIDAD: una comparativa de calidad-precio contra otra marca, lista para volverse ficha.
#   ZTL. Calidad. 9201816          (tienda, la palabra y el codigo de nuestro producto)
#   Nuestro. 181                   (nuestro precio)
#   Alazan. 230.90 203.60          (la otra marca y su precio: menudeo y, si hay, mayoreo)
#   Alazan. Viene deshidratado...  (comentario)
# Se pueden poner varios productos en el mismo mensaje: cada codigo empieza otro.
# Devuelve una lista de @{ codigo; escrito; propio; marca; men; may; nota }.
function FichasCalidad($lineas, $guia, $marcas) {
  $res = New-Object Collections.ArrayList
  $act = $null
  foreach ($l in $lineas) {
    $o = ([regex]::Replace([string]$l, '[*_~`]', '')).Normalize([Text.NormalizationForm]::FormC).Trim()
    if (-not $o) { continue }
    $n = Limpio $o
    if ($n.Length -ne $o.Length) { $o = $n }
    $mask = Mascara $n
    $ps = $RePrecio.Matches($mask)
    $cm = $ReCodigo.Match($n)
    if ($cm.Success) {
      $e = $cm.Value; $cod = $e
      if (-not $guia.ContainsKey($e)) { $c2 = CorrigeCodigo $e $guia $null $null $null; if ($c2) { $cod = $c2 } }
      $act = @{ codigo = $cod; escrito = $e; propio = $null; marca = ''; men = $null; may = $null; nota = ''; ult = '' }
      [void]$res.Add($act)
      if ($ps.Count -gt 0) { $act.propio = ValorPrecio $ps[0].Value; $act.ult = 'propio' }   # "9201811 180"
      continue
    }
    if (-not $act) { continue }
    if ($n -notmatch '[A-Z]{3}') {
      # renglon de puros numeros: el mayoreo que quedo abajo ("Alazan. 230.90" y en otro renglon "203.60")
      if ($ps.Count -gt 0 -and $act.ult -eq 'rival' -and $null -eq $act.may) { $act.may = ValorPrecio $ps[0].Value }
      elseif ($ps.Count -gt 0 -and $act.ult -eq '' -and $null -eq $act.propio) { $act.propio = ValorPrecio $ps[0].Value; $act.ult = 'propio' }
      continue
    }
    if ($n -match '^[^A-Z0-9]*NUESTR[OA]S?(?![A-Z])') {
      if ($ps.Count -gt 0) { $act.propio = ValorPrecio $ps[0].Value; $act.ult = 'propio' }
      else { $act.nota = ($act.nota + ' ' + $o).Trim() }
      continue
    }
    if ($ps.Count -gt 0 -and $null -eq $act.men) {
      $antes = $o.Substring(0, $ps[0].Index)
      $pal = [regex]::Matches((Limpio $antes), '[A-Z]{2,}')
      if ($pal.Count -ge 1 -and $pal.Count -le 4) {
        $marca = ([regex]::Replace($antes, '[\s.:,;$/\-]+$', '') -replace '^[\s.:,;$/\-]+', '').Trim()
        $marca = TituloDe $marca
        foreach ($mk in $marcas) { if ((Limpio ([string]$mk)) -eq (Limpio $marca)) { $marca = [string]$mk } }
        $act.marca = $marca
        $act.men = ValorPrecio $ps[0].Value
        if ($ps.Count -gt 1) { $act.may = ValorPrecio $ps[1].Value }
        $act.ult = 'rival'
        continue
      }
    }
    $act.nota = ($act.nota + ' ' + $o).Trim()
  }
  return , $res
}

# ---------------------------------------------------------------- Cargar

function Visita($vis, [string]$fecha, [string]$siglas, [string]$prom) {
  $k = "$fecha|$siglas|$prom"
  if (-not $vis.ContainsKey($k)) {
    $vis[$k] = @{ fecha = $fecha; siglas = $siglas; promotor = $prom; entrada = $null; salida = $null; antes = $null; despues = $null; ok = $false; fotosEntrada = 0; notas = (New-Object Collections.ArrayList) }
  }
  return $vis[$k]
}

# Codigos de la guia que vienen bien escritos en los renglones de un mensaje.
function CodigosEn($lineas, $guia) {
  $r = @{}
  foreach ($l in $lineas) {
    foreach ($x in [regex]::Matches([string]$l, '(?<![\d.,$])(\d{7})(?!\d)')) { if ($guia.ContainsKey($x.Value)) { $r[$x.Value] = 1 } }
  }
  return $r
}

function AgregaPrecios($lineas, $m, [string]$siglas, [string]$prom, $guia, $guiaFichas, $nPre) {
  $n = 0
  $orig = Recorte $m.texto 300
  $enMsg = CodigosEn $lineas $guia
  # Precio partido en dos renglones: "9200535 20.70" y abajo "18.70", o el codigo solo y abajo "28.80 27.00".
  # El renglon de puros numeros se une al anterior cuando a ese le falta el menudeo o el mayoreo.
  $unidas = New-Object Collections.ArrayList
  foreach ($l in $lineas) {
    $t = (Limpio ([string]$l)).Trim()
    if ($unidas.Count -gt 0 -and $t -match '^[\d\s.,$/\-]+$' -and $t -match '\d' -and $t -notmatch '\d{6,9}') {
      $ant = [string]$unidas[$unidas.Count - 1]
      $pa = LineaProducto $ant $guia $guiaFichas $enMsg
      if ($pa -and ($null -eq $pa.men -or $null -eq $pa.may)) { $unidas[$unidas.Count - 1] = $ant.TrimEnd() + ' ' + ([string]$l).Trim(); continue }
    }
    [void]$unidas.Add($l)
  }
  foreach ($l in $unidas) {
    $p = LineaProducto $l $guia $guiaFichas $enMsg
    if ($null -eq $p) { continue }
    [void]$nPre.Add(@($m.fecha, $m.hora, $siglas, $prom, $p.codigo, $p.men, $p.may, $orig, $p.nota))
    $n++
  }
  return $n
}

# Devuelve -1 si el mensaje trae precios en casi todos los renglones: es una lista de precios mal rotulada.
function AgregaFaltantes([string]$tipo, $lineas, $m, [string]$siglas, [string]$prom, $guia, $guiaFichas, $nFal) {
  $conPrecio = 0; $conCodigo = 0
  foreach ($l in $lineas) {
    if ($l -match '\d{6,9}') { $conCodigo++; if ($l -match '\d{6,9}\D+\d{1,5}(?:[.,]\d+)?(?!\d)') { $conPrecio++ } }
  }
  if ($conPrecio -ge 2 -and $conPrecio -ge (0.5 * $conCodigo)) { return -1 }
  $n = 0
  $orig = Recorte $m.texto 300
  foreach ($p in (ProductosFaltantes $lineas $guia $guiaFichas (CodigosEn $lineas $guia))) {
    if ($p.reporte) {
      [void]$nFal.Add(@($m.fecha, $m.hora, $siglas, $prom, 'REPORTE', '', (Recorte $p.reporte 600), '', (Categoria (Limpio $p.reporte))))
      continue
    }
    [void]$nFal.Add(@($m.fecha, $m.hora, $siglas, $prom, $tipo, $p.codigo, $orig, $p.analisis, ''))
    $n++
  }
  return $n
}

# ---- Como se reconoce lo que ya estaba cargado
# La pagina tambien guarda la base y escribe los numeros sin ceros de sobra (18 en vez de 18.00). Por eso un
# precio se compara por su valor y no por como esta escrito; si no, al volver a cargar un chat se duplicaba.
function TextoNum($x) {
  if ($null -eq $x) { return '' }
  if ($x -is [string]) { return $x }
  return ([double]$x).ToString('0.####', $Inv)
}

# El numero como lo escribiria la pagina: entero si no tiene decimales.
function NumLimpio($x) {
  if ($null -eq $x -or $x -is [string] -or $x -is [bool]) { return $x }
  $d = [Math]::Round([double]$x, 4)
  if ($d -eq [Math]::Truncate($d) -and [Math]::Abs($d) -lt 2000000000) { return [int]$d }
  return $d
}

function ClavePrecio($r) { return (($r[0..4] -join '|') + '|' + (TextoNum $r[5]) + '|' + (TextoNum $r[6])) }

# Un faltante se reconoce por fecha, hora, tienda, promotor, tipo y codigo. El que no trae codigo, ademas por su
# texto y por el producto que se leyo en ese renglon (columna 7). En un REPORTE la columna 7 es el analisis, que
# se escribe despues de la carga: no cuenta, o cada reporte ya analizado se cargaria otra vez.
function ClaveFaltante($r) {
  $k = $r[0..5] -join '|'
  if (-not $r[5]) {
    $k += '|' + $r[6]
    if ($r[4] -ne 'REPORTE') { $k += '|' + $r[7] }
  }
  return $k
}

function Cargar([string[]]$rutas) {
  if (-not $rutas -or $rutas.Count -eq 0) { throw 'Falta la ruta del ZIP: base.ps1 cargar "C:\ruta\chat.zip"' }
  Sincronizar
  $db = AbrirBase
  foreach ($k in 'rutero', 'precios', 'visitas', 'faltantes', 'bitacora') { $db[$k] = Lista $db[$k] }
  foreach ($k in 'competencia', 'calidad') { if ($db.ContainsKey($k)) { $db[$k] = Lista $db[$k] } else { $db[$k] = New-Object Collections.ArrayList } }
  # config.productos: nombres con que escriben un producto -> codigo de la guia ("AVENA EN OJUELA" -> 9205017).
  # config.marcas: como se escribe cada marca de la competencia ("Alazan" con su acento).
  # config.fichasCargadas: fichas de calidad que ya se crearon desde un chat; si se quitan en la pagina no vuelven.
  $aliasProd = @{}
  if ($db['config'].ContainsKey('productos') -and $null -ne $db['config']['productos']) {
    foreach ($k in @($db['config']['productos'].Keys)) { $aliasProd[(ClaveNombre ([string]$k))] = [string]$db['config']['productos'][$k] }
  }
  $script:AliasProd = $aliasProd
  # config.codigos: codigos que alguien teclea mal una y otra vez -> codigo de la guia ("9205049" -> "9205040")
  $script:AliasCod = @{}
  if ($db['config'].ContainsKey('codigos') -and $null -ne $db['config']['codigos']) {
    foreach ($k in @($db['config']['codigos'].Keys)) { $script:AliasCod[[string]$k] = [string]$db['config']['codigos'][$k] }
  }
  $marcas = @()
  if ($db['config'].ContainsKey('marcas') -and $null -ne $db['config']['marcas']) { $marcas = @($db['config']['marcas']) }
  $fichasCargadas = New-Object Collections.ArrayList
  if ($db['config'].ContainsKey('fichasCargadas') -and $null -ne $db['config']['fichasCargadas']) { foreach ($x in $db['config']['fichasCargadas']) { [void]$fichasCargadas.Add([string]$x) } }

  foreach ($ruta in $rutas) {
    $ruta = (Resolve-Path -LiteralPath $ruta).Path
    $chat = LeerChat $ruta
    $msgs = Mensajes $chat.texto
    if ($msgs.Count -eq 0) { throw "No se encontraron mensajes de WhatsApp en $($chat.nombre)" }
    $avisos = New-Object Collections.ArrayList

    $guia = @{}
    foreach ($g in $db['guia']) { $guia[[string]$g[0]] = $g }
    $guiaFichas = IndiceGuia $guia
    $Tie = IndiceTiendas $db['rutero'] $db['config']

    # Pase 1: partir cada mensaje y contar que tiendas reporta cada remitente
    $uso = @{}
    $ult = @{}
    $sola = @{}
    $ent = @{}
    $anun = @{}
    $conCaptura = 0
    foreach ($m in $msgs) {
      if (-not $m.remitente) { continue }
      $sr = ''; $sp = ''; $se = ''
      # Cadena de la competencia que este remitente anuncio hace poco sin mandar la lista ("Chequeo de precio neto...")
      $script:CompReciente = $null
      if ($anun.ContainsKey($m.remitente)) {
        $min = ($m.dt - $anun[$m.remitente].dt).TotalMinutes
        if ($min -ge 0 -and $min -le 15) { $script:CompReciente = $anun[$m.remitente] }
      }
      if ($ent.ContainsKey($m.remitente)) {
        $min = ($m.dt - $ent[$m.remitente].dt).TotalMinutes
        if ($min -ge 0 -and $min -le 15) { $se = $ent[$m.remitente].sig }
      }
      if ($ult.ContainsKey($m.remitente)) {
        $min = ($m.dt - $ult[$m.remitente].dt).TotalMinutes
        if ($min -ge 0 -and $min -le 10) { $sr = $ult[$m.remitente].sig }
      }
      if ($sola.ContainsKey($m.remitente)) {
        $min = ($m.dt - $sola[$m.remitente].dt).TotalMinutes
        if ($min -ge 0 -and $min -le 2) { $sp = $sola[$m.remitente].sig }
      }
      $m.segs = Segmentos $m.texto $Tie $sr $sp $se
      $m.comp = $script:Competencia; $m.compPasos = $script:CompPasos
      foreach ($c in $m.comp) {
        if ($c.cuerpo.Count -eq 0) { $anun[$m.remitente] = @{ cadena = $c.cadena; suc = $c.sucursal; dt = $m.dt } }
        elseif ($anun.ContainsKey($m.remitente)) { $anun.Remove($m.remitente) }
      }
      # Si despues del anuncio mando algo de una tienda de Zorro, la lista que siga ya no es de esa cadena
      if ($m.segs.Count -gt 0 -and $anun.ContainsKey($m.remitente)) { $anun.Remove($m.remitente) }
      if ($m.comp.Count -gt 0 -and -not $uso.ContainsKey($m.remitente)) { $uso[$m.remitente] = @{ total = 0; sig = @{} } }
      if ($script:TiendaSola) { $sola[$m.remitente] = @{ sig = $script:TiendaSola; dt = $m.dt } }
      foreach ($s in $m.segs) { if ($s.tipo -eq 'ENTRADA') { $ent[$m.remitente] = @{ sig = $s.siglas; dt = $m.dt } } }
      if ($m.segs.Count -eq 0) {
        if ($Ignorados -and $m.texto -and -not $script:TiendaSola -and $m.comp.Count -eq 0 -and $m.compPasos.Count -eq 0) { [IO.File]::AppendAllText($Ignorados, "$($m.fecha) $($m.hora) | $($m.remitente) | " + (Recorte $m.texto 400) + "`r`n", $Utf8) }
        continue
      }
      $conCaptura++
      $ult[$m.remitente] = @{ sig = $m.segs[$m.segs.Count - 1].siglas; dt = $m.dt }
      if (-not $uso.ContainsKey($m.remitente)) { $uso[$m.remitente] = @{ total = 0; sig = @{} } }
      $u = $uso[$m.remitente]
      $u.total++
      foreach ($s in $m.segs) { $u.sig[$s.siglas] = [int]$u.sig[$s.siglas] + 1 }
    }
    $mapa = ResolverRemitentes $uso $db $Tie $avisos

    # Pase 2: armar visitas, precios y faltantes
    $vis = @{}
    $nPre = New-Object Collections.ArrayList
    $nFal = New-Object Collections.ArrayList
    $nComp = New-Object Collections.ArrayList
    $nCal = New-Object Collections.ArrayList
    $est = @{}
    foreach ($m in $msgs) {
      $rem = $m.remitente
      if (-not $rem -or -not $mapa.ContainsKey($rem)) { continue }
      $prom = $mapa[$rem]
      if (-not $est.ContainsKey($rem)) { $est[$rem] = @{ ev = (New-Object Collections.ArrayList); cap = $null; capDt = $null; pend = $null; comp = $null; lugar = @{} } }
      $e = $est[$rem]

      # Chequeo de precios en otra cadena: no es una visita ni un precio de Zorro; va a la tabla "competencia".
      # La sucursal sale del encabezado o de la entrada o salida que ese remitente dio ese dia en esa cadena.
      foreach ($cp in $m.compPasos) { if ($cp.sucursal) { $e.lugar[$cp.cadena] = @{ suc = $cp.sucursal; fecha = $m.fecha } } }
      foreach ($c in $m.comp) {
        $suc = $c.sucursal
        if (-not $suc -and $e.lugar.ContainsKey($c.cadena) -and $e.lugar[$c.cadena].fecha -eq $m.fecha) { $suc = $e.lugar[$c.cadena].suc }
        # Tienda de Zorro con la que se compara: la del encabezado ("ZTL XALAPENO PRECIOS") o la de la lista de
        # PRECIOS que el mismo remitente mando hasta 5 minutos antes o despues.
        $sig = $c.siglas
        if (-not $sig -and $e.cap -and $e.cap.tipo -eq 'PRECIOS' -and ($m.dt - $e.capDt).TotalMinutes -le 5) { $sig = $e.cap.siglas }
        $filas = AgregaCompetencia $c.cuerpo $m $c.cadena $suc $sig $prom $guia $guiaFichas $aliasProd $nComp $nPre
        if ($filas.Count -gt 0) { $e.comp = @{ cadena = $c.cadena; suc = $suc; siglas = $sig; dt = $m.dt; filas = $filas } }
        elseif ($c.cuerpo.Count -gt 1) { [void]$avisos.Add("$($m.fecha) $($m.hora): lista de precios de $($c.cadena) sin productos que se puedan leer.") }
      }

      if ($m.segs.Count -eq 0) {
        if ($m.comp.Count -gt 0) { continue }
        if ($m.fotos -gt 0 -and -not $m.texto) {
          # Foto sin texto: se reparte al final, con el paso mas cercano del mismo promotor.
          # La foto con sello de ubicacion no es de anaquel: no se reparte. Tampoco la que trae otro comentario.
          if (-not $m.sello) { [void]$e.ev.Add(@{ tipo = 'foto'; dt = $m.dt; fotos = $m.fotos }) }
        }
        elseif ($m.texto -and $m.fotos -eq 0) {
          # Renglones de producto mandados aparte, antes o despues del mensaje de PRECIOS o FALTANTES
          $lin = @($m.texto -split "`n" | Where-Object { $_.Trim() })
          # Mas renglones de la lista de la competencia que ese remitente acaba de mandar (sin encabezado)
          if ($e.comp -and ($m.dt - $e.comp.dt).TotalMinutes -le 3 -and $lin.Count -ge 2 -and ($lin[0] -notmatch '^\W{0,3}\d{6,9}(?!\d)')) {
            $pc = ProductosCompetencia $lin $guia $guiaFichas $aliasProd
            if ($pc.Count -ge 2 -and $pc.Count -ge (0.6 * $lin.Count)) {
              $mas = AgregaCompetencia $lin $m $e.comp.cadena $e.comp.suc $e.comp.siglas $prom $guia $guiaFichas $aliasProd $nComp $nPre
              foreach ($r in $mas) { [void]$e.comp.filas.Add($r) }
              $e.comp.dt = $m.dt
              continue
            }
          }
          # "ZNZ" y debajo solo codigos: sigue la lista que el remitente acaba de mandar de esa misma tienda
          if ($lin.Count -gt 1 -and $e.cap) {
            $l0 = ([string]$lin[0]).Trim()
            $a0 = AnalizaLinea (Limpio $l0) $l0 $Tie
            if ($a0 -and $a0.clase -eq 'tienda' -and $a0.siglas -eq $e.cap.siglas) { $lin = @($lin | Select-Object -Skip 1) }
          }
          $todos = ($lin.Count -gt 0)
          foreach ($l in $lin) { if ($l -notmatch '^\W{0,3}\d{6,9}(?!\d)') { $todos = $false; break } }
          if ($todos) {
            if ($e.cap -and ($m.dt - $e.capDt).TotalMinutes -le 10) {
              if ($e.cap.tipo -eq 'PRECIOS') { [void](AgregaPrecios $lin $m $e.cap.siglas $prom $guia $guiaFichas $nPre) }
              else { [void](AgregaFaltantes $e.cap.tipo $lin $m $e.cap.siglas $prom $guia $guiaFichas $nFal) }
              $e.capDt = $m.dt
            }
            else { $e.pend = @{ lin = $lin; dt = $m.dt } }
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
          if ($txt -match '\p{L}{3}') {
            [void]$nFal.Add(@($m.fecha, $m.hora, $s.siglas, $prom, 'REPORTE', '', (Recorte $txt 600), '', (Categoria (Limpio $txt))))
          }
          [void]$e.ev.Add(@{ tipo = 'otro'; dt = $m.dt }); $e.cap = $null
          continue
        }

        if ($s.tipo -eq 'CALIDAD') {
          # Comparativa de calidad-precio: cada producto del mensaje queda como una ficha sin fotos (se agregan
          # despues en la pagina). Si el mensaje no trae el formato, se guarda como un reporte de la tienda.
          $hechas = 0
          foreach ($fc in (FichasCalidad $lineas $guia $marcas)) {
            if (-not $guia.ContainsKey($fc.codigo)) {
              [void]$avisos.Add("$($m.fecha) $($m.hora) $($s.siglas): CALIDAD con un c" + [char]0xF3 + "digo que no est" + [char]0xE1 + " en la gu" + [char]0xED + "a ($($fc.escrito)).")
              continue
            }
            if ($null -eq $fc.men -and -not $fc.nota) { continue }
            $marca = $fc.marca
            $nota = ([regex]::Replace($fc.nota, '\s*,\s*', ', ') -replace '\s+([.;:])', '$1' -replace '\s+', ' ').Trim()
            if ($marca -and $nota -and (Limpio $nota).StartsWith((Limpio $marca))) {
              $resto = ($nota.Substring($marca.Length) -replace '^[\s.:,;\-]+', '')
              if ($resto) { $nota = $marca + ': ' + $resto.Substring(0, 1).ToLowerInvariant() + $resto.Substring(1) }
            }
            if ($nota -and $nota -notmatch '[.!?]$') { $nota += '.' }
            if ($null -ne $fc.may -and $marca) { $nota = ($nota + ' Mayoreo de ' + $marca + ': $' + ([double]$fc.may).ToString('0.00', $Inv) + '.').Trim() }
            $pr = New-Object 'Collections.Generic.Dictionary[string,object]'
            $pr['precio'] = NumLimpio $fc.propio; $pr['estrellas'] = $null
            $rv = New-Object 'Collections.Generic.Dictionary[string,object]'
            $rv['cadena'] = $marca; $rv['producto'] = (([string]$guia[$fc.codigo][3]) -replace '\s+a granel.*$', '')
            $rv['precio'] = NumLimpio $fc.men; $rv['estrellas'] = $null
            $f = New-Object 'Collections.Generic.Dictionary[string,object]'
            $f['id'] = 'c' + $m.fecha.Replace('-', '') + $s.siglas.ToLowerInvariant() + $fc.codigo
            $f['codigo'] = $fc.codigo; $f['siglas'] = $s.siglas; $f['fecha'] = $m.fecha
            $f['propio'] = $pr; $f['rival'] = $rv; $f['fotos'] = @(); $f['nota'] = (Recorte $nota 160)
            [void]$nCal.Add($f)
            $hechas++
          }
          if ($hechas -eq 0) {
            $txt = ('Calidad ' + ($lineas -join ' / ')).Trim()
            if (($lineas -join ' ') -match '\p{L}{3}') {
              [void]$nFal.Add(@($m.fecha, $m.hora, $s.siglas, $prom, 'REPORTE', '', (Recorte $txt 600), '', (Categoria (Limpio $txt))))
            }
          }
          [void]$e.ev.Add(@{ tipo = 'otro'; dt = $m.dt }); $e.cap = $null
          continue
        }

        # "ZCM despues" y, en el mismo pie de foto, una frase ("se exhibe el arroz, ya no se lleno el mueble..."):
        # el paso cuenta como siempre y la frase queda como reporte de esa tienda.
        if ($s.tipo -eq 'ANTES' -or $s.tipo -eq 'DESPUES' -or $s.tipo -eq 'AMBOS') {
          $frase = @($lineas | Where-Object { $_ -notmatch 'https?://' -and (Limpio $_) -notmatch '^\W*UBICACION Y VERIFICACION' })
          $txt = ($frase -join ' / ').Trim()
          if ([regex]::Matches($txt, '\p{L}{2,}').Count -ge 5) {
            [void]$nFal.Add(@($m.fecha, $m.hora, $s.siglas, $prom, 'REPORTE', '', (Recorte $txt 600), '', (Categoria (Limpio $txt))))
          }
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
          'AMBOS' {
            $v.antes = [int]$v.antes + $fotos; $v.despues = [int]$v.despues + $fotos
            [void]$e.ev.Add(@{ tipo = 'paso'; dt = $m.dt; v = $v; campo = 'ambos'; propias = $fotos })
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
            if ($n -eq 0 -and $lineas.Count -eq 0 -and $e.pend -and ($m.dt - $e.pend.dt).TotalMinutes -le 2) {
              $n = AgregaPrecios $e.pend.lin $m $s.siglas $prom $guia $guiaFichas $nPre
            }
            $e.pend = $null
            if ($n -eq 0 -and $lineas.Count -gt 0) {
              [void]$v.notas.Add('PRECIOS sin productos que se puedan leer.')
              [void]$avisos.Add("$($m.fecha) $($m.hora) $($s.siglas): PRECIOS sin productos que se puedan leer.")
            }
            [void]$e.ev.Add(@{ tipo = 'otro'; dt = $m.dt })
            $e.cap = @{ tipo = 'PRECIOS'; siglas = $s.siglas }; $e.capDt = $m.dt
            # La lista de la competencia que mando justo antes se compara con esta tienda
            if ($e.comp -and -not $e.comp.siglas -and ($m.dt - $e.comp.dt).TotalMinutes -ge 0 -and ($m.dt - $e.comp.dt).TotalMinutes -le 5) {
              $e.comp.siglas = $s.siglas
              foreach ($r in $e.comp.filas) { $r[4] = $s.siglas }
            }
          }
          default {
            $n = AgregaFaltantes $s.tipo $lineas $m $s.siglas $prom $guia $guiaFichas $nFal
            if ($n -eq -1) {
              [void]$avisos.Add("$($m.fecha) $($m.hora) $($s.siglas): mensaje de FALTANTES que trae precios; no se carg" + (U '\u00f3') + ' como faltantes.')
            }
            elseif ($n -eq 0 -and $lineas.Count -gt 0) {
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
    # Con mala senal las fotos llegan despues del texto de PRECIOS o FALTANTES: si hay uno de esos
    # mensajes en medio, la foto solo se toma dentro de los 3 minutos siguientes al paso.
    foreach ($rem in @($est.Keys)) {
      $ev = $est[$rem].ev
      for ($i = 0; $i -lt $ev.Count; $i++) {
        $f = $ev[$i]
        if ($f.tipo -ne 'foto') { continue }
        $ant = $null; $sig = $null; $corte = $false
        for ($j = $i - 1; $j -ge 0; $j--) { if ($ev[$j].tipo -eq 'paso') { $ant = $ev[$j]; break } elseif ($ev[$j].tipo -eq 'otro') { $corte = $true } }
        for ($j = $i + 1; $j -lt $ev.Count; $j++) { if ($ev[$j].tipo -ne 'foto') { if ($ev[$j].tipo -eq 'paso') { $sig = $ev[$j] }; break } }
        $da = $null; $ds = $null
        if ($ant) {
          $x = ($f.dt - $ant.dt).TotalMinutes
          $lim = 15; if ($ant.campo -eq 'fotosEntrada' -or $corte) { $lim = 3 }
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
        if ($dest) {
          if ($dest.campo -eq 'ambos') { $dest.v.antes = [int]$dest.v.antes + $f.fotos; $dest.v.despues = [int]$dest.v.despues + $f.fotos }
          else { $dest.v[$dest.campo] = [int]$dest.v[$dest.campo] + $f.fotos }
        }
      }
    }

    # Remitentes que antes quedaron sin identificar y ahora tienen nombre
    foreach ($k in @($db['remitentes'].Keys)) {
      $nombre = [string]$db['remitentes'][$k]
      foreach ($t in 'precios', 'faltantes') { foreach ($r in $db[$t]) { if ($r[3] -eq $k) { $r[3] = $nombre } } }
      foreach ($r in $db['visitas']) { if ($r[2] -eq $k) { $r[2] = $nombre } }
      foreach ($r in $db['competencia']) { if ($r[5] -eq $k) { $r[5] = $nombre } }
    }

    # Correcciones a mano que deben sobrevivir a cada carga. Los chats se exportan completos y traen otra vez
    # el mensaje original, asi que la correccion se vuelve a aplicar a lo recien leido antes de mezclarlo.
    # config.correcciones = [{ "fecha", "promotor", "de", "a", "desde", "hasta", "nota" }]  (siglas de -> a).
    $corr = @()
    if ($db['config'].ContainsKey('correcciones') -and $null -ne $db['config']['correcciones']) { $corr = @($db['config']['correcciones']) }
    foreach ($co in $corr) {
      if (-not $co.ContainsKey('de') -or -not $co['de']) { continue }   # las de horario van despues de mezclar
      $cf = [string]$co['fecha']; $cp = [string]$co['promotor']; $cde = [string]$co['de']; $cpara = [string]$co['a']
      $ini = [string]$co['desde']; if (-not $ini) { $ini = '00:00' }
      $fin = [string]$co['hasta']; if (-not $fin) { $fin = '23:59' }
      foreach ($tabla in @($nPre, $nFal)) {
        foreach ($r in $tabla) { if ($r[0] -eq $cf -and $r[3] -eq $cp -and $r[2] -eq $cde -and $r[1] -ge $ini -and $r[1] -le $fin) { $r[2] = $cpara } }
      }
      $kd = "$cf|$cde|$cp"; $kpara = "$cf|$cpara|$cp"
      if ($vis.ContainsKey($kd)) {
        $v = $vis[$kd]
        $hv = $v.entrada; if (-not $hv) { $hv = $v.salida }
        if (-not $hv -or ($hv -ge $ini -and $hv -le $fin)) {
          $vis.Remove($kd)
          if ($vis.ContainsKey($kpara)) {
            $w = $vis[$kpara]
            if ($v.entrada -and (-not $w.entrada -or $v.entrada -lt $w.entrada)) { $w.entrada = $v.entrada }
            if ($v.salida -and (-not $w.salida -or $v.salida -gt $w.salida)) { $w.salida = $v.salida }
            if ($null -ne $v.antes -and ($null -eq $w.antes -or $v.antes -gt $w.antes)) { $w.antes = $v.antes }
            if ($null -ne $v.despues -and ($null -eq $w.despues -or $v.despues -gt $w.despues)) { $w.despues = $v.despues }
            if ($v.ok) { $w.ok = $true }
          }
          else { $v.siglas = $cpara; $vis[$kpara] = $v }
        }
      }
    }
    # Lista que se mando otra vez (la misma comparacion, copiada al dia siguiente): { "fecha", "promotor",
    # "omitir": siglas, "desde", "hasta", "nota" }. Lo que ese promotor mando de esa tienda entre esas horas no
    # se carga: ni precios, ni faltantes, ni la lista de la otra cadena que venia ligada a esa tienda.
    foreach ($co in $corr) {
      if (-not $co.ContainsKey('omitir') -or -not $co['omitir']) { continue }
      $cf = [string]$co['fecha']; $cp = [string]$co['promotor']; $cs = [string]$co['omitir']
      $ini = [string]$co['desde']; if (-not $ini) { $ini = '00:00' }
      $fin = [string]$co['hasta']; if (-not $fin) { $fin = '23:59' }
      foreach ($par in @(@($nPre, 2, 3), @($nFal, 2, 3), @($nComp, 4, 5))) {
        $tabla = $par[0]
        for ($i = $tabla.Count - 1; $i -ge 0; $i--) {
          $r = $tabla[$i]
          if ($r[0] -eq $cf -and $r[$par[2]] -eq $cp -and $r[$par[1]] -eq $cs -and $r[1] -ge $ini -and $r[1] -le $fin) { $tabla.RemoveAt($i) }
        }
      }
      $kd = "$cf|$cs|$cp"
      if ($vis.ContainsKey($kd)) {
        $v = $vis[$kd]
        if (-not $v.entrada -and -not $v.salida -and -not $v.antes -and -not $v.despues) { $vis.Remove($kd) }
      }
    }
    # Precio mal tecleado: { "fecha", "promotor", "siglas", "codigo", "decia", "menudeo", "mayoreo", "nota" }.
    # Cambia el precio de ese producto en lo recien leido ("23073" por "23.73"). "decia" es el menudeo que trae el
    # mensaje: asi solo se corrige ese renglon. "codigoBien" cambia ademas el codigo (venia pegado al precio).
    foreach ($co in $corr) {
      if (-not $co.ContainsKey('codigo') -or -not $co['codigo']) { continue }
      foreach ($r in $nPre) {
        if ($r[0] -ne [string]$co['fecha'] -or $r[3] -ne [string]$co['promotor'] -or $r[2] -ne [string]$co['siglas'] -or $r[4] -ne [string]$co['codigo']) { continue }
        if ($co.ContainsKey('decia') -and $null -ne $co['decia'] -and (TextoNum $r[5]) -ne (TextoNum $co['decia'])) { continue }
        if ($co.ContainsKey('codigoBien') -and $co['codigoBien']) { $r[4] = [string]$co['codigoBien']; $r[8] = '' }
        if ($co.ContainsKey('menudeo') -and $null -ne $co['menudeo']) { $r[5] = $co['menudeo'] }
        if ($co.ContainsKey('mayoreo') -and $null -ne $co['mayoreo']) { $r[6] = $co['mayoreo'] }
        $nt = ''
        if ($co.ContainsKey('nota')) { $nt = [string]$co['nota'] }
        if ($nt -and ([string]$r[8]).IndexOf($nt) -lt 0) { $r[8] = (([string]$r[8]) + ' ' + $nt).Trim() }
      }
    }

    # Mezclar con la base. Los chats se exportan completos cada vez: lo ya cargado no se duplica.
    $idx = @{}
    foreach ($r in $db['precios']) { $idx[(ClavePrecio $r)] = 1 }
    $sumPre = 0
    foreach ($r in $nPre) {
      $r[5] = NumLimpio $r[5]; $r[6] = NumLimpio $r[6]
      $k = ClavePrecio $r
      if ($idx.ContainsKey($k)) { continue }
      $idx[$k] = 1; [void]$db['precios'].Add($r); $sumPre++
    }
    $idx = @{}
    foreach ($r in $db['faltantes']) { $idx[(ClaveFaltante $r)] = 1 }
    $sumFal = 0
    foreach ($r in $nFal) {
      $k = ClaveFaltante $r
      if ($idx.ContainsKey($k)) { continue }
      $idx[$k] = 1; [void]$db['faltantes'].Add($r); $sumFal++
    }
    $idx = @{}
    foreach ($r in $db['competencia']) { $idx[(ClaveCompetencia $r)] = 1 }
    $sumComp = 0
    foreach ($r in $nComp) {
      $r[8] = NumLimpio $r[8]; $r[9] = NumLimpio $r[9]
      $k = ClaveCompetencia $r
      if ($idx.ContainsKey($k)) { continue }
      $idx[$k] = 1; [void]$db['competencia'].Add($r); $sumComp++
    }
    # Fichas de calidad-precio: una por tienda, dia y producto. La que ya se creo una vez no se vuelve a crear,
    # aunque el chat la traiga de nuevo: en la pagina pudo cambiar (fotos, precios) o haberse quitado.
    # Tampoco se crea si en la pagina ya hicieron la ficha de ese producto, en esa tienda y ese dia.
    $ya = @{}; $hechas = @{}
    foreach ($f in $db['calidad']) { $ya[[string]$f['id']] = 1; $hechas["$($f['codigo'])|$($f['siglas'])|$($f['fecha'])"] = 1 }
    foreach ($x in $fichasCargadas) { $ya[$x] = 1 }
    $sumCal = 0; $anotadas = 0
    foreach ($f in $nCal) {
      $id = [string]$f['id']
      if ($ya.ContainsKey($id)) { continue }
      $ya[$id] = 1; [void]$fichasCargadas.Add($id); $anotadas++
      if ($hechas.ContainsKey("$($f['codigo'])|$($f['siglas'])|$($f['fecha'])")) { continue }
      [void]$db['calidad'].Add($f); $sumCal++
    }
    if ($anotadas -gt 0) { $db['config']['fichasCargadas'] = $fichasCargadas.ToArray() }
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

    # Correcciones de horario: { "fecha", "promotor", "siglas", "entrada", "salida", "nota" }. Para cuando alguien
    # repite mas tarde su entrada o su salida (ya con las siglas) y la visita quedaria con la hora del segundo aviso.
    foreach ($co in $corr) {
      if (-not $co.ContainsKey('siglas') -or -not $co['siglas']) { continue }
      if ($co.ContainsKey('codigo') -and $co['codigo']) { continue }   # correccion de un precio (arriba)
      $k = "$($co['fecha'])|$($co['siglas'])|$($co['promotor'])"
      if (-not $ivis.ContainsKey($k)) { continue }
      $r = $ivis[$k]
      if ($co.ContainsKey('entrada') -and $co['entrada']) { $r[3] = [string]$co['entrada'] }
      if ($co.ContainsKey('salida') -and $co['salida']) { $r[4] = [string]$co['salida'] }
      # "antes" y "despues": cuenta de fotos, cuando rotularon las fotos de una tienda con las siglas de otra
      if ($co.ContainsKey('antes') -and $null -ne $co['antes']) { $r[5] = [int]$co['antes'] }
      if ($co.ContainsKey('despues') -and $null -ne $co['despues']) { $r[6] = [int]$co['despues'] }
      $nt = ''
      if ($co.ContainsKey('nota')) { $nt = [string]$co['nota'] }
      if ($nt -and ([string]$r[11]).IndexOf($nt) -lt 0) { $r[11] = (([string]$r[11]) + ' ' + $nt).Trim() }
    }

    # Siglas que no estan en el rutero
    $nuevas = @{}
    foreach ($r in $db['visitas']) { if (-not $Tie.sig.ContainsKey([string]$r[1])) { $nuevas[[string]$r[1]] = 1 } }
    foreach ($r in $db['faltantes']) { if (-not $Tie.sig.ContainsKey([string]$r[2])) { $nuevas[[string]$r[2]] = 1 } }
    foreach ($r in $db['precios']) { if (-not $Tie.sig.ContainsKey([string]$r[2])) { $nuevas[[string]$r[2]] = 1 } }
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
    if ($sumComp -gt 0 -or $sumCal -gt 0) { Write-Host "  Competencia: $sumComp precios de otras cadenas. Fichas de calidad-precio nuevas (sin fotos): $sumCal." }
    $sinCod = 0
    foreach ($r in $nComp) { if (-not $r[6]) { $sinCod++ } }
    if ($sinCod -gt 0) { Write-Host "  De la competencia, $sinCod renglones sin producto igual en la guia (se guardan con el nombre que escribieron)." }
    foreach ($a in $avisos) { Write-Host "  Aviso: $a" }
  }

  GuardarBase $db
  Write-Host ''
  Write-Host "Base guardada: $Base"
  Write-Host "Total: $($db['precios'].Count) precios, $($db['visitas'].Count) visitas, $($db['faltantes'].Count) faltantes y reportes."
}

# ---------------------------------------------------------------- Comparativa de calidad-precio desde aqui
# Para cuando el usuario manda las fotos y los datos por el chat en vez de capturarla en la pagina.
# Las fotos se reducen y se cifran igual que en js/calidad.js y js/cifrado.js: lado largo de 1280, JPEG 75,
# llave propia de 64 bytes, archivo = IV (16) + HMAC-SHA256 (32) + AES-256-CBC.

# Carpeta de las fotos: datos\fotos junto a datos\base.js; para otra base (pruebas), <nombre>-fotos.
function CarpetaFotos {
  $dir = Split-Path -Parent $Base
  if ([IO.Path]::GetFileName($Base) -ieq 'base.js') { return (Join-Path $dir 'fotos') }
  return (Join-Path $dir ([IO.Path]::GetFileNameWithoutExtension($Base) + '-fotos'))
}

function IdAzar([string]$prefijo) {
  $abc = 'abcdefghijklmnopqrstuvwxyz0123456789'
  $sb = New-Object Text.StringBuilder $prefijo
  foreach ($x in (Azar 24)) { if ($x -lt 252 -and $sb.Length -lt ($prefijo.Length + 12)) { [void]$sb.Append($abc[$x % 36]) } }
  return $sb.ToString()
}

# Reduce una foto, la cifra y la escribe en la carpeta. Devuelve su id, su llave (base64) y su peso en KB.
function FotoCifrada([string]$ruta, [string]$carpeta) {
  if (-not (Test-Path -LiteralPath $ruta -PathType Leaf)) { throw "No existe la foto: $ruta" }
  Add-Type -AssemblyName System.Drawing
  try { $img = [System.Drawing.Image]::FromFile((Resolve-Path -LiteralPath $ruta).Path) }
  catch { throw "La foto no se pudo leer (sirven JPG y PNG): $ruta" }
  try {
    # el telefono guarda la foto acostada y anota como girarla
    if ($img.PropertyIdList -contains 0x0112) {
      $giros = @{ 2 = 'RotateNoneFlipX'; 3 = 'Rotate180FlipNone'; 4 = 'Rotate180FlipX'; 5 = 'Rotate90FlipX'; 6 = 'Rotate90FlipNone'; 7 = 'Rotate270FlipX'; 8 = 'Rotate270FlipNone' }
      $o = [int]$img.GetPropertyItem(0x0112).Value[0]
      if ($giros.ContainsKey($o)) { $img.RotateFlip([System.Drawing.RotateFlipType]$giros[$o]) }
    }
    $k = [Math]::Min(1.0, 1280.0 / [Math]::Max($img.Width, $img.Height))
    $w = [Math]::Max(1, [int][Math]::Round($img.Width * $k))
    $h = [Math]::Max(1, [int][Math]::Round($img.Height * $k))
    $bmp = New-Object System.Drawing.Bitmap($w, $h)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.Clear([System.Drawing.Color]::White)
    $g.DrawImage($img, 0, 0, $w, $h)
    $g.Dispose()
    $codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' } | Select-Object -First 1
    $par = New-Object System.Drawing.Imaging.EncoderParameters(1)
    $par.Param[0] = [System.Drawing.Imaging.EncoderParameter]::new([System.Drawing.Imaging.Encoder]::Quality, [long]75)
    $ms = New-Object IO.MemoryStream
    $bmp.Save($ms, $codec, $par)
    $bmp.Dispose()
    $jpg = $ms.ToArray()
  }
  finally { $img.Dispose() }
  $llave = Azar 64
  $aes = [System.Security.Cryptography.Aes]::Create()
  $aes.Mode = [System.Security.Cryptography.CipherMode]::CBC
  $aes.Padding = [System.Security.Cryptography.PaddingMode]::PKCS7
  $aes.Key = (Sub $llave 0 32)
  $aes.GenerateIV()
  $iv = $aes.IV
  $datos = $aes.CreateEncryptor().TransformFinalBlock($jpg, 0, $jpg.Length)
  $aes.Dispose()
  $mac = Firma (Sub $llave 32 32) $iv $datos
  $archivo = New-Object byte[] (48 + $datos.Length)
  [Array]::Copy($iv, 0, $archivo, 0, 16)
  [Array]::Copy($mac, 0, $archivo, 16, 32)
  [Array]::Copy($datos, 0, $archivo, 48, $datos.Length)
  $id = IdAzar 'f'
  [IO.File]::WriteAllBytes((Join-Path $carpeta ($id + '.bin')), $archivo)
  $r = New-Object 'Collections.Generic.Dictionary[string,object]'
  $r['id'] = $id; $r['k'] = [Convert]::ToBase64String($llave); $r['lado'] = ''; $r['kb'] = [int][Math]::Round($archivo.Length / 1024.0)
  $r['_px'] = "$w x $h"
  return $r
}

function NumeroONulo($v, [string]$que) {
  if ($null -eq $v -or [string]$v -eq '') { return $null }
  $n = 0.0
  if (-not [double]::TryParse(([string]$v).Replace(',', '.'), [Globalization.NumberStyles]::Float, $Inv, [ref]$n) -or $n -le 0) { throw "$que no es un numero mayor que cero." }
  return [Math]::Round($n, 2)
}

function EstrellasONulo($v, [string]$que) {
  if ($null -eq $v -or [string]$v -eq '') { return $null }
  $n = 0
  if (-not [int]::TryParse([string]$v, [ref]$n) -or $n -lt 1 -or $n -gt 5) { throw "$que debe ser un entero de 1 a 5." }
  return $n
}

# Lee privado\<algo>.json: { "codigo", "siglas", "fecha", "propio": { "precio", "estrellas", "fotos": [rutas] },
# "rival": { "cadena", "producto", "precio", "estrellas", "fotos": [rutas] }, "nota" } y agrega la ficha.
function AgregarComparativa([string]$rutaJson) {
  if (-not $rutaJson -or -not (Test-Path -LiteralPath $rutaJson -PathType Leaf)) { throw 'Uso: base.ps1 comparativa <archivo.json con los datos y las rutas de las fotos>' }
  $c = (Ser).DeserializeObject([IO.File]::ReadAllText($rutaJson, $Utf8))
  Sincronizar
  $db = AbrirBase
  $codigo = ([string]$c['codigo']).Trim()
  $producto = $null
  foreach ($g in $db['guia']) { if ([string]$g[0] -eq $codigo) { $producto = [string]$g[3] } }
  if ($null -eq $producto) { throw "El codigo '$codigo' no esta en la guia." }
  $siglas = ([string]$c['siglas']).Trim().ToUpperInvariant()
  if ($siglas -and $siglas -notmatch '^[A-Z0-9]{3}$') { throw 'Las siglas de la tienda son tres letras o numeros.' }
  if ($siglas) {
    $hay = $false
    foreach ($r in $db['rutero']) { if ([string]$r[0] -eq $siglas) { $hay = $true } }
    if (-not $hay) { Write-Host "AVISO: las siglas $siglas no estan en el rutero." }
  }
  $fecha = ([string]$c['fecha']).Trim()
  if ($fecha -notmatch '^\d{4}-\d{2}-\d{2}$') { throw 'La fecha va como AAAA-MM-DD.' }
  $p = $c['propio']; $r = $c['rival']
  if ($null -eq $p -or $null -eq $r) { throw 'Faltan los datos de "propio" o de "rival".' }
  $cadena = ([string]$r['cadena']).Trim()
  if (-not $cadena) { throw 'Falta la cadena del competidor.' }
  $precioRival = NumeroONulo $r['precio'] 'El precio del competidor'
  if ($null -eq $precioRival) { throw 'Falta el precio del competidor.' }
  $precioPropio = NumeroONulo $p['precio'] 'El precio de nuestro producto'
  $estPropio = EstrellasONulo $p['estrellas'] 'La calificacion de nuestro producto'
  $estRival = EstrellasONulo $r['estrellas'] 'La calificacion del competidor'

  $carpeta = CarpetaFotos
  New-Item -ItemType Directory -Force $carpeta | Out-Null
  $fotos = New-Object Collections.ArrayList
  $resumen = @()
  foreach ($lado in 'propio', 'rival') {
    $lista = @()
    if ($c[$lado].ContainsKey('fotos') -and $null -ne $c[$lado]['fotos']) { $lista = @($c[$lado]['fotos']) }
    if ($lista.Count -gt 2) { throw 'Son hasta 2 fotos de cada lado.' }
    foreach ($ruta in $lista) {
      $f = FotoCifrada ([string]$ruta) $carpeta
      $f['lado'] = $lado
      $resumen += "$lado $($f['_px']) $($f['kb']) KB"
      [void]$f.Remove('_px')
      [void]$fotos.Add($f)
    }
  }
  $hayPropia = $false
  foreach ($f in $fotos) { if ($f['lado'] -eq 'propio') { $hayPropia = $true } }
  if (-not $hayPropia) { throw 'Falta al menos una foto de nuestro producto.' }

  $dp = New-Object 'Collections.Generic.Dictionary[string,object]'
  $dp['precio'] = $precioPropio; $dp['estrellas'] = $estPropio
  $dr = New-Object 'Collections.Generic.Dictionary[string,object]'
  $dr['cadena'] = $cadena; $dr['producto'] = ([string]$r['producto']).Trim(); $dr['precio'] = $precioRival; $dr['estrellas'] = $estRival
  $ficha = New-Object 'Collections.Generic.Dictionary[string,object]'
  $ficha['id'] = IdAzar 'f'
  $ficha['codigo'] = $codigo; $ficha['siglas'] = $siglas; $ficha['fecha'] = $fecha
  $ficha['propio'] = $dp; $ficha['rival'] = $dr
  $ficha['fotos'] = $fotos.ToArray()
  $nota = ([string]$c['nota']).Trim()
  if ($nota.Length -gt 160) { $nota = $nota.Substring(0, 160) }
  $ficha['nota'] = $nota

  $todas = New-Object Collections.ArrayList
  if ($db.ContainsKey('calidad') -and $null -ne $db['calidad']) { foreach ($x in $db['calidad']) { [void]$todas.Add($x) } }
  [void]$todas.Add($ficha)
  $db['calidad'] = $todas.ToArray()
  GuardarBase $db
  Write-Host "Comparativa agregada: $($ficha['id']). Fotos: $($resumen -join '; ')."
  Write-Host "Fichas de calidad-precio en la base: $($todas.Count). Fotos en: $carpeta"
  Write-Host 'Falta publicar (base.ps1 publicar).'
}

# ---------------------------------------------------------------- Acciones

switch ($Accion.ToLowerInvariant()) {
  'cargar' { Cargar $Entradas }
  'comparativa' { AgregarComparativa $(if ($Entradas) { $Entradas[0] } else { '' }) }
  'estado' {
    $db = AbrirBase
    Write-Host "Base: $Base"
    Write-Host "Actualizada: $($db['actualizado'])"
    Write-Host "Guia: $(@($db['guia']).Count) productos. Rutero: $(@($db['rutero']).Count) filas."
    Write-Host "Capturas: $(@($db['precios']).Count) precios, $(@($db['visitas']).Count) visitas, $(@($db['faltantes']).Count) faltantes y reportes."
    $nComp = 0; if ($db.ContainsKey('competencia')) { $nComp = @($db['competencia']).Count }
    $nCal = 0; if ($db.ContainsKey('calidad')) { $nCal = @($db['calidad']).Count }
    Write-Host "Competencia: $nComp precios de otras cadenas. Fichas de calidad-precio: $nCal."
    Write-Host "Cargas: $(@($db['bitacora']).Count)"
    foreach ($b in $db['bitacora']) { Write-Host "  $($b[0])  $($b[1])  $($b[2]) a $($b[3])  +$($b[4]) precios, +$($b[5]) visitas, +$($b[6]) faltantes" }
    foreach ($k in @($db['remitentes'].Keys)) { Write-Host "  Remitente: $k = $($db['remitentes'][$k])" }
    $cfg = $db['config']
    if ($null -ne $cfg -and $cfg.ContainsKey('llaves') -and $null -ne $cfg['llaves']) { Write-Host "Registro de llaves: $(@($cfg['llaves']).Count) (ver con: base.ps1 llaves)" }
  }
  'llaves' {
    # Lo que lee la tarea programada de los lunes. Solo nombres y fechas: nunca imprime una llave ni la clave.
    Sincronizar
    $db = AbrirBase
    try { [Console]::OutputEncoding = $Utf8 } catch { }
    $hoy = (Get-Date).Date
    $cfg = $db['config']
    $lista = @()
    if ($null -ne $cfg -and $cfg.ContainsKey('llaves') -and $null -ne $cfg['llaves']) { $lista = @($cfg['llaves']) }
    Write-Host "Registro de llaves al $($hoy.ToString('yyyy-MM-dd', $Inv)) (base actualizada: $($db['actualizado']))"
    $vencidas = 0; $pronto = 0; $activas = 0; $sinfecha = 0
    foreach ($l in $lista) {
      if ([string]$l['retirada']) { continue }
      $activas++
      $v = [string]$l['vence']
      $cuando = 'no vence'; $nota = ''
      if ($v -eq '?') { $cuando = 'FECHA SIN ANOTAR'; $sinfecha++ }
      if ($v -match '^\d{4}-\d{2}-\d{2}$') {
        $dias = ([datetime]::ParseExact($v, 'yyyy-MM-dd', $Inv) - $hoy).Days
        $cuando = "vence $v"
        if ($dias -lt 0) { $nota = "VENCIDA hace $(-$dias) dias"; $vencidas++ }
        elseif ($dias -le 30) { $nota = "VENCE PRONTO: faltan $dias dias"; $pronto++ }
        else { $nota = "faltan $dias dias" }
      }
      Write-Host ("  [{0}] {1} | {2} | {3} {4}" -f [string]$l['tipo'], [string]$l['nombre'], [string]$l['id'], $cuando, $nota)
    }
    if ($activas -eq 0) { Write-Host '  (sin llaves registradas todavia)' }
    Write-Host "RESUMEN: activas=$activas vencidas=$vencidas pronto=$pronto sinfecha=$sinfecha"
  }
  'abrir' {
    Sincronizar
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
    Sincronizar
    $db = AbrirBase
    if (-not $Nueva) { $Nueva = Read-Host 'Clave nueva (minimo 12 caracteres), o "auto" para generar una' }
    $Nueva = $Nueva.Trim()
    if ($Nueva -eq 'auto') { $Nueva = NuevaClave }
    if ($Nueva.Length -lt 12) { throw 'La clave debe tener al menos 12 caracteres.' }
    New-Item -ItemType Directory -Force $Privado | Out-Null
    if ($script:BaseReal) {
      # la clave anterior se conserva por si hay que volver atras antes de publicar
      if (Test-Path -LiteralPath $RutaClave) { Copy-Item -LiteralPath $RutaClave -Destination (Join-Path $Privado 'clave-anterior.txt') -Force }
      [IO.File]::WriteAllText($RutaClave, $Nueva, $Utf8)
      $Clave = $null
    }
    else { $Clave = $Nueva }
    $script:Sal = $null
    RegistroAcceso $db $true
    GuardarBase $db
    if ($script:BaseReal) { Write-Host 'Clave cambiada. La nueva esta en privado\clave.txt (la anterior, en privado\clave-anterior.txt). Falta publicar (base.ps1 publicar) y avisar a quienes usan la pagina.' }
    else { Write-Host 'Clave de la base de prueba cambiada (no se toco privado\clave.txt).' }
  }
  'publicar' {
    git -C $Raiz add -A
    git -C $Raiz commit -m ("Actualiza la base " + (Get-Date).ToString('yyyy-MM-dd HH:mm', $Inv))
    git -C $Raiz push
  }
  default {
    Write-Host 'Uso:'
    Write-Host '  base.ps1 cargar <chat.zip> [otro.zip ...]'
    Write-Host '  base.ps1 estado | abrir | guardar | clave | llaves | publicar'
  }
}
