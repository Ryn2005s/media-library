# Re-saves the Drive previews (previews/drive/*.jpg) at JPEG quality 72, roughly halving their size
# with no visible difference at preview size. Safe to rerun: a file is only replaced if it gets smaller.
#
#   powershell -ExecutionPolicy Bypass -File scripts/compress-previews.ps1

param([int]$Quality = 72)

Add-Type -AssemblyName System.Drawing
$dir = Join-Path $PSScriptRoot "..\previews\drive"
$codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$params = [System.Drawing.Imaging.EncoderParameters]::new(1)
$params.Param[0] = [System.Drawing.Imaging.EncoderParameter]::new([System.Drawing.Imaging.Encoder]::Quality, [long]$Quality)

$before = 0; $after = 0; $replaced = 0; $failed = @()
foreach ($f in Get-ChildItem $dir -Filter *.jpg) {
  $before += $f.Length
  $tmp = "$($f.FullName).tmp"
  try {
    $img = [System.Drawing.Image]::FromFile($f.FullName)
    try { $img.Save($tmp, $codec, $params) } finally { $img.Dispose() }
    $newLen = (Get-Item $tmp).Length
    if ($newLen -lt $f.Length) { Move-Item -Force $tmp $f.FullName; $after += $newLen; $replaced++ }
    else { Remove-Item $tmp; $after += $f.Length }
  } catch {
    $failed += $f.Name; $after += $f.Length
    if (Test-Path $tmp) { Remove-Item $tmp }
  }
}
"{0} of {1} previews re-saved: {2:N1} MB -> {3:N1} MB" -f $replaced, (Get-ChildItem $dir -Filter *.jpg).Count, ($before/1MB), ($after/1MB)
if ($failed) { "Could not read: " + ($failed -join ", ") }
