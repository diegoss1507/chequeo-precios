# Servidor local para ver la pagina antes de publicarla: http://localhost:8765/
# Solo atiende a esta computadora. Con ?prueba=1 la pagina abre privado\prueba.js (base de ejemplo).
param([int]$Puerto = 8765)
$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent $PSScriptRoot
$tipos = @{ '.html' = 'text/html; charset=utf-8'; '.css' = 'text/css; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.json' = 'application/json'; '.svg' = 'image/svg+xml'; '.png' = 'image/png'; '.ico' = 'image/x-icon' }
$oyente = New-Object System.Net.HttpListener
$oyente.Prefixes.Add("http://localhost:$Puerto/")
$oyente.Start()
Write-Host "Sirviendo $raiz en http://localhost:$Puerto/"
try {
  while ($oyente.IsListening) {
    $ctx = $oyente.GetContext()
    try {
      $rel = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath).TrimStart('/')
      if (-not $rel) { $rel = 'index.html' }
      $ruta = [IO.Path]::GetFullPath((Join-Path $raiz $rel))
      if ($ruta.StartsWith($raiz, [StringComparison]::OrdinalIgnoreCase) -and (Test-Path -LiteralPath $ruta -PathType Leaf)) {
        $bytes = [IO.File]::ReadAllBytes($ruta)
        $ext = [IO.Path]::GetExtension($ruta).ToLowerInvariant()
        $ctx.Response.ContentType = $(if ($tipos.ContainsKey($ext)) { $tipos[$ext] } else { 'application/octet-stream' })
        $ctx.Response.Headers.Add('Cache-Control', 'no-store')
        $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
      }
      else { $ctx.Response.StatusCode = 404 }
    }
    catch { $ctx.Response.StatusCode = 500 }
    finally { $ctx.Response.Close() }
  }
}
finally { $oyente.Stop() }
