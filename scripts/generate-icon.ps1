param(
    [string]$OutputPath = (Join-Path (Split-Path -Parent $PSScriptRoot) "native\HabitDaily.ico")
)

$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.Drawing

$outDir = Split-Path -Parent $OutputPath
if (-not (Test-Path $outDir)) {
    New-Item -ItemType Directory -Path $outDir -Force | Out-Null
}

function New-HabitIconBitmap {
    param([int]$Size)

    $bmp = New-Object System.Drawing.Bitmap($Size, $Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    try {
        $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
        $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
        $g.Clear([System.Drawing.Color]::Transparent)

        $pad = [Math]::Max(1.0, $Size * 0.06)
        $w = $Size - (2.0 * $pad)
        $r = [Math]::Max(2.0, $Size * 0.24)
        $d = $r * 2.0

        $path = New-Object System.Drawing.Drawing2D.GraphicsPath
        $path.AddArc($pad, $pad, $d, $d, 180, 90)
        $path.AddArc($pad + $w - $d, $pad, $d, $d, 270, 90)
        $path.AddArc($pad + $w - $d, $pad + $w - $d, $d, $d, 0, 90)
        $path.AddArc($pad, $pad + $w - $d, $d, $d, 90, 90)
        $path.CloseFigure()

        $rect = New-Object System.Drawing.RectangleF($pad, $pad, $w, $w)
        $cCoral  = [System.Drawing.Color]::FromArgb(255, 255, 92, 119)  # #FF5C77
        $cViolet = [System.Drawing.Color]::FromArgb(255, 139, 92, 246)  # #8B5CF6
        $cSky    = [System.Drawing.Color]::FromArgb(255, 14, 165, 233)  # #0EA5E9
        $cMint   = [System.Drawing.Color]::FromArgb(255, 16, 201, 151)  # #10C997

        $brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush($rect, $cCoral, $cMint, 45.0)
        $blend = New-Object System.Drawing.Drawing2D.ColorBlend
        $blend.Colors = [System.Drawing.Color[]]@($cCoral, $cViolet, $cSky, $cMint)
        $blend.Positions = [single[]]@(0.0, 0.36, 0.72, 1.0)
        $brush.InterpolationColors = $blend
        $g.FillPath($brush, $path)

        # Cheerful top-left luminous glow
        $glowRect = New-Object System.Drawing.RectangleF(($pad + $w * 0.08), ($pad + $w * 0.06), ($w * 0.65), ($w * 0.45))
        $glowBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
            $glowRect,
            [System.Drawing.Color]::FromArgb(75, 255, 255, 255),
            [System.Drawing.Color]::FromArgb(0, 255, 255, 255),
            90.0
        )
        $g.SetClip($path)
        $g.FillEllipse($glowBrush, $glowRect)
        $g.ResetClip()

        # Subtle bright inner highlight ring
        $ringPenWidth = [Math]::Max(1.0, $Size * 0.035)
        $ringPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(90, 255, 255, 255), $ringPenWidth)
        $g.DrawPath($ringPen, $path)

        # Crisp white checkmark
        $stroke = [Math]::Max(1.8, $Size * 0.115)
        $checkPen = New-Object System.Drawing.Pen([System.Drawing.Color]::White, $stroke)
        $checkPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
        $checkPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
        $checkPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round

        $p1 = New-Object System.Drawing.PointF(($Size * 0.25), ($Size * 0.54))
        $p2 = New-Object System.Drawing.PointF(($Size * 0.43), ($Size * 0.70))
        $p3 = New-Object System.Drawing.PointF(($Size * 0.72), ($Size * 0.35))
        $g.DrawLines($checkPen, [System.Drawing.PointF[]]@($p1, $p2, $p3))

        # Cheerful sunny/mint sparkle accent at top-right
        $sx = $Size * 0.76
        $sy = $Size * 0.24
        $srOuter = [Math]::Max(1.6, $Size * 0.10)
        $srInner = $srOuter * 0.36
        $sparklePts = New-Object System.Drawing.PointF[] 8
        for ($i = 0; $i -lt 8; $i++) {
            $angle = $i * [Math]::PI / 4.0
            $rad = if ($i % 2 -eq 0) { $srOuter } else { $srInner }
            $sparklePts[$i] = New-Object System.Drawing.PointF(
                [single]($sx + [Math]::Cos($angle) * $rad),
                [single]($sy + [Math]::Sin($angle) * $rad)
            )
        }
        $sparkleBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 255, 244, 179))
        $g.FillPolygon($sparkleBrush, $sparklePts)

        $sparkleBrush.Dispose()
        $glowBrush.Dispose()
        $checkPen.Dispose()
        $ringPen.Dispose()
        $brush.Dispose()
        $path.Dispose()
    }
    finally {
        $g.Dispose()
    }

    return $bmp
}

function Convert-BitmapToDibBytes {
    param([System.Drawing.Bitmap]$Bitmap)

    $w = $Bitmap.Width
    $h = $Bitmap.Height

    $ms = New-Object System.IO.MemoryStream
    $bw = New-Object System.IO.BinaryWriter($ms)

    # BITMAPINFOHEADER (40 bytes)
    $bw.Write([uint32]40)               # biSize
    $bw.Write([int32]$w)                # biWidth
    $bw.Write([int32]($h * 2))          # biHeight (XOR + AND masks)
    $bw.Write([uint16]1)                # biPlanes
    $bw.Write([uint16]32)               # biBitCount (32bpp BGRA)
    $bw.Write([uint32]0)                # biCompression (BI_RGB)
    $bw.Write([uint32]0)                # biSizeImage (0 for BI_RGB)
    $bw.Write([int32]0)                 # biXPelsPerMeter
    $bw.Write([int32]0)                 # biYPelsPerMeter
    $bw.Write([uint32]0)                # biClrUsed
    $bw.Write([uint32]0)                # biClrImportant

    # Pixel data (bottom-up BGRA)
    for ($y = $h - 1; $y -ge 0; $y--) {
        for ($x = 0; $x -lt $w; $x++) {
            $px = $Bitmap.GetPixel($x, $y)
            $bw.Write([byte]$px.B)
            $bw.Write([byte]$px.G)
            $bw.Write([byte]$px.R)
            $bw.Write([byte]$px.A)
        }
    }

    # 1bpp AND mask (bottom-up, rows padded to 4-byte boundary)
    $rowBytes = [int]([Math]::Ceiling($w / 32.0) * 4)
    $andRow = New-Object byte[] $rowBytes
    for ($y = $h - 1; $y -ge 0; $y--) {
        [Array]::Clear($andRow, 0, $rowBytes)
        for ($x = 0; $x -lt $w; $x++) {
            $px = $Bitmap.GetPixel($x, $y)
            if ($px.A -lt 128) {
                $byteIdx = [int][Math]::Floor($x / 8)
                $bitIdx = 7 - ($x % 8)
                $andRow[$byteIdx] = [byte]($andRow[$byteIdx] -bor (1 -shl $bitIdx))
            }
        }
        $bw.Write([byte[]]$andRow)
    }

    $bw.Flush()
    $bytes = $ms.ToArray()
    $bw.Dispose()
    $ms.Dispose()
    return ,$bytes
}

$sizes = @(16, 32, 48, 64)
$images = @()

foreach ($sz in $sizes) {
    $bmp = New-HabitIconBitmap -Size $sz
    try {
        [byte[]]$data = Convert-BitmapToDibBytes -Bitmap $bmp
        $images += [PSCustomObject]@{
            Size = $sz
            Data = $data
        }
    }
    finally {
        $bmp.Dispose()
    }
}

$fs = [System.IO.File]::Create($OutputPath)
$writer = New-Object System.IO.BinaryWriter($fs)
try {
    # ICONDIR header
    $writer.Write([uint16]0)                 # idReserved
    $writer.Write([uint16]1)                 # idType (1 = ICO)
    $writer.Write([uint16]$images.Count)     # idCount

    $offset = 6 + (16 * $images.Count)
    foreach ($img in $images) {
        $dimByte = if ($img.Size -ge 256) { [byte]0 } else { [byte]$img.Size }
        $writer.Write($dimByte)              # bWidth
        $writer.Write($dimByte)              # bHeight
        $writer.Write([byte]0)               # bColorCount
        $writer.Write([byte]0)               # bReserved
        $writer.Write([uint16]1)             # wPlanes
        $writer.Write([uint16]32)            # wBitCount
        $writer.Write([uint32]$img.Data.Length) # dwBytesInRes
        $writer.Write([uint32]$offset)       # dwImageOffset
        $offset += $img.Data.Length
    }

    foreach ($img in $images) {
        [byte[]]$chunk = $img.Data
        $writer.Write($chunk, 0, $chunk.Length)
    }
    $writer.Flush()
}
finally {
    $writer.Dispose()
    $fs.Dispose()
}

# Validate icon loads cleanly in System.Drawing.Icon
$testIcon = New-Object System.Drawing.Icon($OutputPath)
$testIcon.Dispose()

Write-Host "Generated icon: $OutputPath"
