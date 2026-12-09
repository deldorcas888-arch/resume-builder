$ErrorActionPreference = "Stop"

$root = [IO.Path]::GetFullPath($PSScriptRoot)
$rootPrefix = $root.TrimEnd([IO.Path]::DirectorySeparatorChar) + [IO.Path]::DirectorySeparatorChar
$publicFiles = @{
  "index.html" = "index.html"
  "styles.css" = "styles.css"
  "app.js" = "app.js"
  "assets/ibs-campus-1.jpg" = "assets\ibs-campus-1.jpg"
  "assets/ibs-campus-2.jpg" = "assets\ibs-campus-2.jpg"
  "assets/ibs-campus-3.jpg" = "assets\ibs-campus-3.jpg"
  "assets/ibs-campus-aerial.jpg" = "assets\ibs-campus-aerial.jpg"
  "assets/ibs-university-logo.png" = "assets\ibs-university-logo.png"
  "assets/vendor/mammoth.browser.min.js" = "assets\vendor\mammoth.browser.min.js"
  "assets/vendor/pdf.mjs" = "assets\vendor\pdf.mjs"
  "assets/vendor/pdf.worker.mjs" = "assets\vendor\pdf.worker.mjs"
}
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://127.0.0.1:8765/")
$listener.Start()

$contentTypes = @{
  ".css" = "text/css"
  ".html" = "text/html"
  ".jpg" = "image/jpeg"
  ".js" = "text/javascript"
  ".mjs" = "text/javascript"
  ".png" = "image/png"
}

Write-Host "IBSUniversity CDC CV Builder is available at http://127.0.0.1:8765/ (press Ctrl+C to stop)."

try {
  while ($listener.IsListening) {
    $context = $listener.GetContext()
    try {
      $context.Response.Headers["X-Content-Type-Options"] = "nosniff"
      $context.Response.Headers["Referrer-Policy"] = "no-referrer"
      if ($context.Request.HttpMethod -ne "GET") {
        $context.Response.StatusCode = 405
        continue
      }

      $relativePath = [Uri]::UnescapeDataString($context.Request.Url.LocalPath.TrimStart("/")).Replace("\", "/")
      if ([string]::IsNullOrWhiteSpace($relativePath)) {
        $relativePath = "index.html"
      }

      if (!$publicFiles.ContainsKey($relativePath)) {
        $context.Response.StatusCode = 404
        continue
      }

      $filePath = [IO.Path]::GetFullPath([IO.Path]::Combine($root, $publicFiles[$relativePath]))
      if (!$filePath.StartsWith($rootPrefix, [StringComparison]::OrdinalIgnoreCase)) {
        $context.Response.StatusCode = 403
        continue
      }
      if (!(Test-Path -LiteralPath $filePath -PathType Leaf)) {
        $context.Response.StatusCode = 404
        continue
      }

      $extension = [IO.Path]::GetExtension($filePath).ToLowerInvariant()
      if ($contentTypes.ContainsKey($extension)) {
        $context.Response.ContentType = $contentTypes[$extension]
      }
      $bytes = [IO.File]::ReadAllBytes($filePath)
      $context.Response.ContentLength64 = $bytes.Length
      $context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
    } finally {
      $context.Response.Close()
    }
  }
} finally {
  $listener.Stop()
  $listener.Close()
}
