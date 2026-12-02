# Servidor local para ver la pagina antes de publicarla: http://localhost:8765/
# Solo atiende a esta computadora. Con ?prueba=1 la pagina abre privado\prueba.js (base de ejemplo).
#
# Tambien imita lo minimo de la API de GitHub bajo /api-prueba/ para probar el guardado directo y el
# buzon de promotores sin tocar GitHub. Solo ASCII en este archivo.
#   Repositorios: prueba/pagina (publico; sus datos son privado\prueba.js, privado\prueba-buzon.js y
#                 privado\prueba-fotos\) y cualquier carpeta de privado\api-prueba\<usuario>\<repo>\ (privados).
#   Llaves:       privado\api-prueba\_llaves.json  { "llave": { "usuario/repo": "rw" | "r" }, "otra": { "vencida": true } }
#   Fallas:       privado\api-prueba\_falla.txt, una por renglon y se gastan al usarse:
#                 "<GET|PUT|DELETE|*> <401|403|409|422|500|corte>"  (con "corte" el navegador suele reintentar solo)
param([int]$Puerto = 8765)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Web.Extensions
$raiz = Split-Path -Parent $PSScriptRoot
$privado = Join-Path $raiz 'privado'
$apiRaiz = Join-Path $privado 'api-prueba'
$utf8 = New-Object System.Text.UTF8Encoding($false)
$tipos = @{ '.html' = 'text/html; charset=utf-8'; '.css' = 'text/css; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.json' = 'application/json'; '.svg' = 'image/svg+xml'; '.png' = 'image/png'; '.ico' = 'image/x-icon'; '.webmanifest' = 'application/manifest+json' }
$ser = New-Object System.Web.Script.Serialization.JavaScriptSerializer
$ser.MaxJsonLength = [int]::MaxValue

function J([string]$s) { return $ser.Serialize($s) }

function ShaGit([byte[]]$b) {
  $cab = [Text.Encoding]::ASCII.GetBytes('blob ' + $b.Length + [char]0)
  $todo = New-Object byte[] ($cab.Length + $b.Length)
  [Array]::Copy($cab, 0, $todo, 0, $cab.Length)
  [Array]::Copy($b, 0, $todo, $cab.Length, $b.Length)
  $sha = [Security.Cryptography.SHA1]::Create()
  try { return (($sha.ComputeHash($todo) | ForEach-Object { $_.ToString('x2') }) -join '') } finally { $sha.Dispose() }
}

function Responder($ctx, [int]$codigo, [string]$json) {
  $b = $utf8.GetBytes($json)
  $ctx.Response.StatusCode = $codigo
  $ctx.Response.ContentType = 'application/json; charset=utf-8'
  $ctx.Response.Headers.Add('Cache-Control', 'no-store')
  $ctx.Response.OutputStream.Write($b, 0, $b.Length)
}

function Mensaje($ctx, [int]$codigo, [string]$texto) { Responder $ctx $codigo ('{"message":' + (J $texto) + ',"status":"' + $codigo + '"}') }

# Carpeta de un repositorio de prueba, o $null si no existe.
function CarpetaRepo([string]$repo) {
  if ($repo -notmatch '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$' -or $repo.Contains('..')) { return $null }
  $c = Join-Path $apiRaiz ($repo.Replace('/', '\'))
  if ($repo -eq 'prueba/pagina') { New-Item -ItemType Directory -Force $c | Out-Null }
  if (Test-Path -LiteralPath $c -PathType Container) { return $c }
  return $null
}

# Archivo en disco de una ruta del repositorio, o $null si la ruta no es valida.
function ArchivoRepo([string]$repo, [string]$carpeta, [string]$ruta) {
  if ($ruta -notmatch '^[A-Za-z0-9_./-]+$' -or $ruta.Contains('..') -or $ruta.StartsWith('/') -or $ruta.StartsWith('_')) { return $null }
  if ($repo -eq 'prueba/pagina') {
    if ($ruta -eq 'datos/base.js') { return (Join-Path $privado 'prueba.js') }
    if ($ruta -eq 'datos/buzon.js') { return (Join-Path $privado 'prueba-buzon.js') }
    if ($ruta -match '^datos/fotos/([A-Za-z0-9_.-]+)$') { return (Join-Path (Join-Path $privado 'prueba-fotos') $Matches[1]) }
  }
  return (Join-Path $carpeta ($ruta.Replace('/', '\')))
}

function Falla([string]$metodo) {
  $f = Join-Path $apiRaiz '_falla.txt'
  if (-not (Test-Path -LiteralPath $f)) { return '' }
  $l = @([IO.File]::ReadAllLines($f) | Where-Object { $_.Trim() })
  for ($i = 0; $i -lt $l.Count; $i++) {
    $p = $l[$i].Trim() -split '\s+'
    if ($p.Count -eq 2 -and ($p[0] -eq '*' -or $p[0] -eq $metodo)) {
      $resto = @(); for ($k = 0; $k -lt $l.Count; $k++) { if ($k -ne $i) { $resto += $l[$k] } }
      [IO.File]::WriteAllLines($f, [string[]]$resto)
      return $p[1]
    }
  }
  return ''
}

function Api($ctx, [string]$rel) {
  $metodo = $ctx.Request.HttpMethod
  # Mandos de las pruebas (no existen en GitHub): programar fallas y vaciar un repositorio de prueba.
  if ($metodo -eq 'POST' -and $rel -eq '_falla') {
    $lector = New-Object IO.StreamReader($ctx.Request.InputStream, $utf8)
    [IO.File]::WriteAllText((Join-Path $apiRaiz '_falla.txt'), $lector.ReadToEnd(), $utf8)
    $lector.Dispose()
    Responder $ctx 200 '{}'
    return
  }
  if ($metodo -eq 'POST' -and $rel -eq '_limpiar') {
    $c = CarpetaRepo ([string]$ctx.Request.QueryString['repo'])
    if ($null -eq $c) { Mensaje $ctx 404 'Not Found'; return }
    foreach ($a in @(Get-ChildItem -LiteralPath $c -Recurse -File)) { if ($a.Name -ne 'LEEME.txt') { Remove-Item -LiteralPath $a.FullName -Force } }
    Responder $ctx 200 '{}'
    return
  }
  $m = [regex]::Match($rel, '^repos/([^/]+/[^/]+)(?:/(contents|git/trees|git/blobs)/(.+))?$')
  if (-not $m.Success) { Mensaje $ctx 404 'Not Found'; return }
  $repo = $m.Groups[1].Value; $clase = $m.Groups[2].Value; $resto = $m.Groups[3].Value

  $falla = Falla $metodo
  if ($falla -eq 'corte') { $ctx.Response.Abort(); return }
  if ($falla) { Mensaje $ctx ([int]$falla) 'Falla de prueba'; return }

  # llave
  $aut = [string]$ctx.Request.Headers['Authorization']
  $token = ''
  if ($aut -match '^Bearer\s+(.+)$') { $token = $Matches[1].Trim() }
  $llaves = @{}
  $fl = Join-Path $apiRaiz '_llaves.json'
  if (Test-Path -LiteralPath $fl) { $llaves = $ser.DeserializeObject([IO.File]::ReadAllText($fl, $utf8)) }
  if (-not $token -or -not $llaves.ContainsKey($token) -or $llaves[$token].ContainsKey('vencida')) { Mensaje $ctx 401 'Bad credentials'; return }
  $permiso = ''
  if ($llaves[$token].ContainsKey($repo)) { $permiso = [string]$llaves[$token][$repo] }
  $publico = ($repo -eq 'prueba/pagina')
  $carpeta = CarpetaRepo $repo
  if ($null -eq $carpeta -or (-not $permiso -and -not $publico)) { Mensaje $ctx 404 'Not Found'; return }
  if ($metodo -ne 'GET' -and $permiso -ne 'rw') { Mensaje $ctx 403 'Resource not accessible by personal access token'; return }
  $crudo = ([string]$ctx.Request.Headers['Accept']) -like '*raw*'

  if (-not $clase) {
    if ($metodo -ne 'GET') { Mensaje $ctx 404 'Not Found'; return }
    Responder $ctx 200 ('{"full_name":' + (J $repo) + ',"private":' + $(if ($publico) { 'false' } else { 'true' }) + ',"default_branch":"main"}')
    return
  }

  if ($clase -eq 'git/trees') {
    $ent = New-Object Collections.Generic.List[string]
    $dirs = @{}
    foreach ($a in @(Get-ChildItem -LiteralPath $carpeta -Recurse -File | Sort-Object FullName)) {
      $r = $a.FullName.Substring($carpeta.Length + 1).Replace('\', '/')
      if ($r.StartsWith('_')) { continue }
      $d = Split-Path -Parent $r
      if ($d -and -not $dirs.ContainsKey($d)) { $dirs[$d] = 1; $ent.Add('{"path":' + (J $d.Replace('\', '/')) + ',"mode":"040000","type":"tree","sha":"' + ('0' * 40) + '"}') }
      $b = [IO.File]::ReadAllBytes($a.FullName)
      $ent.Add('{"path":' + (J $r) + ',"mode":"100644","type":"blob","sha":"' + (ShaGit $b) + '","size":' + $b.Length + '}')
    }
    if ($ent.Count -eq 0) { Mensaje $ctx 409 'Git Repository is empty.'; return }
    Responder $ctx 200 ('{"sha":"' + ('1' * 40) + '","truncated":false,"tree":[' + ($ent -join ',') + ']}')
    return
  }

  if ($clase -eq 'git/blobs') {
    foreach ($a in @(Get-ChildItem -LiteralPath $carpeta -Recurse -File)) {
      $b = [IO.File]::ReadAllBytes($a.FullName)
      if ((ShaGit $b) -eq $resto) {
        if ($crudo) { $ctx.Response.ContentType = 'application/octet-stream'; $ctx.Response.OutputStream.Write($b, 0, $b.Length) }
        else { Responder $ctx 200 ('{"sha":"' + $resto + '","size":' + $b.Length + ',"encoding":"base64","content":"' + [Convert]::ToBase64String($b) + '"}') }
        return
      }
    }
    Mensaje $ctx 404 'Not Found'
    return
  }

  # contents
  $archivo = ArchivoRepo $repo $carpeta $resto
  if ($null -eq $archivo) { Mensaje $ctx 404 'Not Found'; return }
  $existe = Test-Path -LiteralPath $archivo -PathType Leaf
  $actual = ''
  if ($existe) { $bytes = [IO.File]::ReadAllBytes($archivo); $actual = ShaGit $bytes }

  if ($metodo -eq 'GET') {
    if (-not $existe) { Mensaje $ctx 404 'Not Found'; return }
    if ($crudo) { $ctx.Response.ContentType = 'application/octet-stream'; $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length); return }
    $cont = ''; $cod = 'none'
    if ($bytes.Length -le 1048576) { $cont = [Convert]::ToBase64String($bytes, [Base64FormattingOptions]::InsertLineBreaks).Replace("`r", ''); $cod = 'base64' }
    Responder $ctx 200 ('{"name":' + (J (Split-Path -Leaf $resto)) + ',"path":' + (J $resto) + ',"sha":"' + $actual + '","size":' + $bytes.Length + ',"encoding":"' + $cod + '","content":' + (J $cont) + '}')
    return
  }

  $lector = New-Object IO.StreamReader($ctx.Request.InputStream, $utf8)
  $cuerpo = $ser.DeserializeObject($lector.ReadToEnd())
  $lector.Dispose()
  $sha = ''
  if ($null -ne $cuerpo -and $cuerpo.ContainsKey('sha')) { $sha = [string]$cuerpo['sha'] }

  if ($metodo -eq 'PUT') {
    if ($existe -and -not $sha) { Mensaje $ctx 422 "Invalid request.`n`n`"sha`" wasn't supplied."; return }
    if ($existe -and $sha -ne $actual) { Mensaje $ctx 409 "$resto does not match $sha"; return }
    if (-not $existe -and $sha) { Mensaje $ctx 422 'Invalid request. The sha does not match any file.'; return }
    $b64 = ([string]$cuerpo['content']) -replace '\s', ''
    $nuevo = [Convert]::FromBase64String($b64)
    New-Item -ItemType Directory -Force (Split-Path -Parent $archivo) | Out-Null
    [IO.File]::WriteAllBytes($archivo, $nuevo)
    Responder $ctx $(if ($existe) { 200 } else { 201 }) ('{"content":{"name":' + (J (Split-Path -Leaf $resto)) + ',"path":' + (J $resto) + ',"sha":"' + (ShaGit $nuevo) + '","size":' + $nuevo.Length + '},"commit":{"sha":"' + ('2' * 40) + '"}}')
    return
  }

  if ($metodo -eq 'DELETE') {
    if (-not $existe) { Mensaje $ctx 404 'Not Found'; return }
    if (-not $sha) { Mensaje $ctx 422 "Invalid request.`n`n`"sha`" wasn't supplied."; return }
    if ($sha -ne $actual) { Mensaje $ctx 409 "$resto does not match $sha"; return }
    Remove-Item -LiteralPath $archivo -Force
    Responder $ctx 200 ('{"content":null,"commit":{"sha":"' + ('3' * 40) + '"}}')
    return
  }
  Mensaje $ctx 404 'Not Found'
}

$oyente = New-Object System.Net.HttpListener
$oyente.Prefixes.Add("http://localhost:$Puerto/")
$oyente.Start()
Write-Host "Sirviendo $raiz en http://localhost:$Puerto/"
try {
  while ($oyente.IsListening) {
    $ctx = $oyente.GetContext()
    try {
      $rel = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath).TrimStart('/')
      if ($rel.StartsWith('api-prueba/')) { Api $ctx $rel.Substring(11) }
      else {
        if (-not $rel -or $rel.EndsWith('/')) { $rel += 'index.html' }
        $ruta = [IO.Path]::GetFullPath((Join-Path $raiz $rel))
        if ($ruta.StartsWith($raiz, [StringComparison]::OrdinalIgnoreCase) -and (Test-Path -LiteralPath $ruta -PathType Leaf)) {
          $bytes = [IO.File]::ReadAllBytes($ruta)
          $ext = [IO.Path]::GetExtension($ruta).ToLowerInvariant()
          $ctx.Response.ContentType = $(if ($tipos.ContainsKey($ext)) { $tipos[$ext] } else { 'application/octet-stream' })
          $ctx.Response.Headers.Add('Cache-Control', 'no-store')
          if ($ctx.Request.HttpMethod -ne 'HEAD') { $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length) }
        }
        else { $ctx.Response.StatusCode = 404 }
      }
    }
    catch { Write-Host "ERROR en $($ctx.Request.HttpMethod) $($ctx.Request.Url.AbsolutePath): $_"; try { $ctx.Response.StatusCode = 500 } catch { } }
    finally { try { $ctx.Response.Close() } catch { } }
  }
}
finally { $oyente.Stop() }
