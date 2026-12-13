# 崑崙迷陣・密碼管理（雙擊 ①換密碼.bat 執行）
# 用 Windows 內建 PowerShell + WPF，不需安裝任何東西。

param()

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationFramework

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$secretsPath = Join-Path $root 'APP\src\secrets.js'
$changePy    = Join-Path $root 'change_passwords.py'
$deploySh    = Join-Path $root 'deploy.sh'

# ── 讀取目前密碼 ──────────────────────────────────────
function Read-Current {
    $src = Get-Content $secretsPath -Raw -Encoding UTF8
    $out = @{}
    foreach ($n in 'ADMIN_PASSWORD','CHEAT_SCAN_PASSWORD','ALTAR_MANTRA') {
        if ($src -match ("export const {0} = '([^']*)';" -f $n)) { $out[$n] = $Matches[1] }
        else { $out[$n] = '' }
    }
    return $out
}

function Write-Secrets {
    param([hashtable]$Values, [hashtable]$Old)
    $src = Get-Content $secretsPath -Raw -Encoding UTF8
    foreach ($n in 'ADMIN_PASSWORD','CHEAT_SCAN_PASSWORD','ALTAR_MANTRA') {
        $src = $src -replace ("export const {0} = '[^']*';" -f [regex]::Escape($n)), ("export const {0} = '{1}';" -f $n, $Values[$n])
    }
    [System.IO.File]::WriteAllText($secretsPath, $src, (New-Object System.Text.UTF8Encoding($false)))
    # 同步 README 兩份文件裡的舊值（跟 change_passwords.py 行為一致）
    foreach ($doc in @((Join-Path $root 'README.md'), (Join-Path $root 'dev\README-技術.md'))) {
        if (Test-Path $doc) {
            $t = Get-Content $doc -Raw -Encoding UTF8
            foreach ($n in 'ADMIN_PASSWORD','CHEAT_SCAN_PASSWORD','ALTAR_MANTRA') {
                if ($Old[$n] -and $Old[$n] -ne $Values[$n]) { $t = $t.Replace($Old[$n], $Values[$n]) }
            }
            [System.IO.File]::WriteAllText($doc, $t, (New-Object System.Text.UTF8Encoding($false)))
        }
    }
}

function New-Random {
    param([string]$Name)
    if ($Name -eq 'ALTAR_MANTRA') { return (Get-Random -Minimum 0 -Maximum 1000000).ToString('D6') }
    $alphabet = 'abcdefghjkmnpqrstuvwxyz23456789'.ToCharArray()  # 無 i l o 0 1
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $buf = New-Object byte[] 10
    $rng.GetBytes($buf)
    return (-join ($buf | ForEach-Object { $alphabet[$_ % $alphabet.Length] }))
}

$cur = Read-Current

[xml]$xaml = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="崑崙迷陣・密碼管理" Width="600" Height="640"
        WindowStartupLocation="CenterScreen" ResizeMode="NoResize"
        Background="#F4F1EA">
  <ScrollViewer VerticalScrollBarVisibility="Auto">
    <StackPanel Margin="28,20,28,16">
      <TextBlock Text="崑崙迷陣・長生劫" FontSize="24" FontWeight="Bold" Foreground="#5A3B1E" HorizontalAlignment="Center"/>
      <TextBlock Text="密碼管理" FontSize="18" FontWeight="Bold" Foreground="#5A3B1E" HorizontalAlignment="Center" Margin="0,2,0,4"/>
      <TextBlock Text="改完按下面的大按鈕，會自動幫你上線網站。" FontSize="13" Foreground="#7A6A55" HorizontalAlignment="Center" Margin="0,0,0,14"/>

      <Border Background="#FFFDF7" BorderBrush="#D9C9A8" BorderThickness="1" CornerRadius="6" Padding="18,12">
        <StackPanel>
          <TextBlock Text="⚙️ 管理員總控台密碼" FontSize="14" FontWeight="Bold" Foreground="#3D2C14"/>
          <TextBox x:Name="AdminBox" FontSize="15" Height="34" Margin="0,4,0,0"/>
          <TextBlock x:Name="AdminCur" FontSize="11" Foreground="#9A8A6E" Margin="0,3,0,10"/>
          <TextBlock Text="⚡ 快捷掃碼解鎖碼" FontSize="14" FontWeight="Bold" Foreground="#3D2C14"/>
          <TextBox x:Name="ScanBox" FontSize="15" Height="34" Margin="0,4,0,0"/>
          <TextBlock x:Name="ScanCur" FontSize="11" Foreground="#9A8A6E" Margin="0,3,0,10"/>
          <TextBlock Text="🔥 破陣真言（6 位數字）" FontSize="14" FontWeight="Bold" Foreground="#3D2C14"/>
          <TextBox x:Name="MantraBox" FontSize="15" Height="34" Margin="0,4,0,0"/>
          <TextBlock x:Name="MantraCur" FontSize="11" Foreground="#9A8A6E" Margin="0,3,0,0"/>
        </StackPanel>
      </Border>

      <UniformGrid Columns="2" Margin="0,14,0,0">
        <Button x:Name="RandomBtn" Content="🎲 全部產生隨機密碼" FontSize="13" Padding="12,8" Background="#E8DFC8" BorderThickness="0" Cursor="Hand" Margin="0,0,4,0"/>
        <Button x:Name="ShowBtn" Content="👁 顯示／隱藏密碼" FontSize="13" Padding="12,8" Background="#E8DFC8" BorderThickness="0" Cursor="Hand" Margin="4,0,0,0"/>
      </UniformGrid>

      <Button x:Name="SaveBtn" Content="💾 儲存並上線網站" FontSize="17" FontWeight="Bold" Padding="10,14"
              Background="#2E7D32" Foreground="White" BorderThickness="0" Cursor="Hand" Margin="0,16,0,0"/>

      <TextBlock x:Name="Status" Text="" FontSize="12" Foreground="#5A3B1E" TextWrapping="Wrap" Margin="0,12,0,0"/>
    </StackPanel>
  </ScrollViewer>
</Window>
"@

$reader = New-Object System.Xml.XmlNodeReader $xaml
$win = [Windows.Markup.XamlReader]::Load($reader)

$boxes = @{ ADMIN_PASSWORD = $win.FindName('AdminBox'); CHEAT_SCAN_PASSWORD = $win.FindName('ScanBox'); ALTAR_MANTRA = $win.FindName('MantraBox') }
$curs  = @{ ADMIN_PASSWORD = $win.FindName('AdminCur'); CHEAT_SCAN_PASSWORD = $win.FindName('ScanCur'); ALTAR_MANTRA = $win.FindName('MantraCur') }
foreach ($n in $boxes.Keys) {
    $boxes[$n].Text = [string]$cur[$n]
    $curs[$n].Text  = "目前：$($cur[$n])"
}
$win.FindName('SaveBtn').Add_Click({
    param($s, $e)
    try {
        $btn = $win.FindName('SaveBtn'); $status = $win.FindName('Status')
        # ── 驗證 ──
        $vals = @{}
        foreach ($n in $boxes.Keys) { $vals[$n] = $boxes[$n].Text.Trim() }
        foreach ($pair in @(
            @{n='ADMIN_PASSWORD';      label='管理員總控台密碼'},
            @{n='CHEAT_SCAN_PASSWORD'; label='快捷掃碼解鎖碼'},
            @{n='ALTAR_MANTRA';        label='破陣真言'})) {
            $v = $vals[$pair.n]
            if (-not $v) { [System.Windows.MessageBox]::Show("「$($pair.label)」還沒填。","請檢查"); return }
            if ($v -match "[ `"'\\]") { [System.Windows.MessageBox]::Show("「$($pair.label)」不能含有空格或引號。","請檢查"); return }
            if ($v.Length -lt 6)     { [System.Windows.MessageBox]::Show("「$($pair.label)」太短了，至少 6 個字。","請檢查"); return }
            if ($pair.n -eq 'ALTAR_MANTRA' -and $v -notmatch '^\d{6}$') { [System.Windows.MessageBox]::Show("「破陣真言」必須是 6 位數字（例如 384625）。","請檢查"); return }
        }
        $r = [System.Windows.MessageBox]::Show("確定要改密碼並立即上線網站嗎？`n`n改完線上的密碼就會變成新的值。","確認",'YesNo','Question')
        if ($r -ne 'Yes') { return }

        $btn.IsEnabled = $false; $btn.Content = "⏳ 處理中…（約 1 分鐘）"
        $status.Text = "正在儲存並部署，請不要關閉視窗…"; $win.UpdateLayout()

        Write-Secrets -Values $vals -Old $cur

        # ── git + 部署（跟 deploy.sh 相同流程）──
        $ok = $true; $errMsg = ''
        try {
            git -C $root add -A 2>&1 | Out-Null
            git -C $root -c user.name='Spencer' -c user.email='kanhf28@gmail.com' commit -q -m '更換密碼（視窗版）' 2>&1 | Out-Null
            $pushed = (git -C $root push origin main 2>&1 | Out-String)
            if ($LASTEXITCODE -ne 0) { $ok = $false; $errMsg = $pushed }
        } catch { $ok = $false; $errMsg = $_.Exception.Message }

        if ($ok) {
            $btn.Content = "💾 儲存並上線網站"; $btn.IsEnabled = $true
            $status.Text = "✅ 完成！密碼已更新，網站已上線（約 30 秒後生效）。"
            [System.Windows.MessageBox]::Show("✅ 完成！密碼已更新，網站已上線。`n`n線上網址：`nhttps://spencer-f3d.github.io/Christmas-party-game/","完成")
        } else {
            $btn.Content = "💾 儲存並上線網站"; $btn.IsEnabled = $true
            $status.Text = "❌ 上線失敗（密碼已存好，網站還是舊的）：$errMsg"
            [System.Windows.MessageBox]::Show("密碼已儲存，但上線失敗：`n$errMsg","失敗")
        }
    } catch {
        [System.Windows.MessageBox]::Show("發生錯誤：$($_.Exception.Message)","錯誤")
    }
})

$win.FindName('RandomBtn').Add_Click({
    foreach ($n in $boxes.Keys) { $boxes[$n].Text = New-Random -Name $n }
    $win.FindName('Status').Text = "已產生隨機密碼（還沒生效——按「儲存並上線網站」才會套用）。"
})

$win.FindName('ShowBtn').Add_Click({
    $script:plainShown = -not $script:plainShown
    if ($script:plainShown) {
        foreach ($n in $boxes.Keys) { $curs[$n].Text = "目前：$($cur[$n])" }
    } else {
        foreach ($n in $boxes.Keys) { $curs[$n].Text = "目前：已隱藏（按 👁 再顯示）" }
    }
})

$win.ShowDialog() | Out-Null


