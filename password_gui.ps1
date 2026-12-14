# 崑崙迷陣・密碼管理（雙擊 ①換密碼.bat 執行）
# Windows 10/11 內建 PowerShell + WPF，全新電腦零安裝。
param()

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationFramework

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$secretsPath = Join-Path $root 'APP\src\secrets.js'

. (Join-Path $root 'deploy_lib.ps1')

if (-not (Ensure-Git)) { Read-Host '按 Enter 結束'; exit 1 }

# ── 讀取目前密碼 ──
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
        # -replace 的第二參數是「替代模板」：$& / $1 / $0 會被展開成匹配內容或群組，
        # 密碼裡打 $& 就會寫進一段莫名其妙的字串（實測會膨脹成整行 pattern）。
        # 先用字串方法把 $ 換成 $$（模板轉義），送進 -replace 才會被當成字面 $。
        $safe = ([string]$Values[$n]).Replace('$', '$$')
        $src = $src -replace ("export const {0} = '[^']*';" -f [regex]::Escape($n)), ("export const {0} = '{1}';" -f $n, $safe)
    }
    [System.IO.File]::WriteAllText($secretsPath, $src, (New-Object System.Text.UTF8Encoding($false)))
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
    $alphabet = 'abcdefghjkmnpqrstuvwxyz23456789'.ToCharArray()
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $buf = New-Object byte[] 10
    $rng.GetBytes($buf)
    return (-join ($buf | ForEach-Object { $alphabet[$_ % $alphabet.Length] }))
}

$cur = Read-Current

[xml]$xaml = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="崑崙迷陣・密碼管理" Width="600" Height="660"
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
          <Grid Margin="0,4,0,0">
            <PasswordBox x:Name="AdminBox" FontSize="15" Height="34"/>
            <TextBox x:Name="AdminPlain" FontSize="15" Height="34" Visibility="Collapsed"/>
          </Grid>
          <TextBlock x:Name="AdminCur" FontSize="11" Foreground="#9A8A6E" Margin="0,3,0,10"/>
          <TextBlock Text="⚡ 快捷掃碼解鎖碼" FontSize="14" FontWeight="Bold" Foreground="#3D2C14"/>
          <Grid Margin="0,4,0,0">
            <PasswordBox x:Name="ScanBox" FontSize="15" Height="34"/>
            <TextBox x:Name="ScanPlain" FontSize="15" Height="34" Visibility="Collapsed"/>
          </Grid>
          <TextBlock x:Name="ScanCur" FontSize="11" Foreground="#9A8A6E" Margin="0,3,0,10"/>
          <TextBlock Text="🔥 破陣真言（6 位數字）" FontSize="14" FontWeight="Bold" Foreground="#3D2C14"/>
          <Grid Margin="0,4,0,0">
            <PasswordBox x:Name="MantraBox" FontSize="15" Height="34"/>
            <TextBox x:Name="MantraPlain" FontSize="15" Height="34" Visibility="Collapsed"/>
          </Grid>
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
$plains = @{ ADMIN_PASSWORD = $win.FindName('AdminPlain'); CHEAT_SCAN_PASSWORD = $win.FindName('ScanPlain'); ALTAR_MANTRA = $win.FindName('MantraPlain') }
$curs  = @{ ADMIN_PASSWORD = $win.FindName('AdminCur'); CHEAT_SCAN_PASSWORD = $win.FindName('ScanCur'); ALTAR_MANTRA = $win.FindName('MantraCur') }

# 讀出「目前畫面上真正輸入的值」：顯示狀態下看 TextBox，隱藏狀態下看 PasswordBox。
# 這兩個控制項是互相鏡像的，任何時候只有一個是可見的。
# 注意 PasswordBox 沒有 .Text 屬性（只有 .Password）；寫成 .Text 在非嚴格模式下
# 會安靜地拿到 $null，於是隱藏狀態下儲存會寫進空字串——這裡必須用 .Password。
function Get-BoxValue {
    param([string]$Name)
    if ($script:plainShown) { return [string]$plains[$Name].Text }
    return [string]$boxes[$Name].Password
}

# 把值同時寫進兩個控制項，讓切換顯示／隱藏不會丟掉剛打的內容。
function Set-BoxValue {
    param([string]$Name, [string]$Value)
    $boxes[$Name].Password = $Value
    $plains[$Name].Text = $Value
}

foreach ($n in $boxes.Keys) {
    Set-BoxValue -Name $n -Value ([string]$cur[$n])
    $curs[$n].Text  = "目前：$($cur[$n])"
}

$script:plainShown = $false

$win.FindName('ShowBtn').Add_Click({
    # 原本這裡只切換下方「目前：…」的說明文字，輸入框本身是 TextBox，
    # 密碼從頭到尾都以明碼顯示——按鈕等於沒有作用。
    # 現在輸入框改成 PasswordBox（圓點遮蔽），按鈕真正切換 PasswordBox／TextBox。
    $script:plainShown = -not $script:plainShown
    foreach ($n in $boxes.Keys) {
        if ($script:plainShown) {
            $plains[$n].Text = $boxes[$n].Password
            $plains[$n].Visibility = 'Visible'
            $boxes[$n].Visibility = 'Collapsed'
            $curs[$n].Text = "目前：$($cur[$n])"
        } else {
            $boxes[$n].Password = $plains[$n].Text
            $boxes[$n].Visibility = 'Visible'
            $plains[$n].Visibility = 'Collapsed'
            $curs[$n].Text = "目前：已隱藏（按 👁 再顯示）"
        }
    }
})

$win.FindName('RandomBtn').Add_Click({
    foreach ($n in $boxes.Keys) { Set-BoxValue -Name $n -Value (New-Random -Name $n) }
    $win.FindName('Status').Text = "已產生隨機密碼（還沒生效——按「儲存並上線網站」才會套用）。"
})

$win.FindName('SaveBtn').Add_Click({
    param($s, $e)
    try {
        $btn = $win.FindName('SaveBtn'); $status = $win.FindName('Status')
        $vals = @{}
        foreach ($n in $boxes.Keys) { $vals[$n] = (Get-BoxValue -Name $n).Trim() }
        foreach ($pair in @(
            @{n='ADMIN_PASSWORD';      label='管理員總控台密碼'},
            @{n='CHEAT_SCAN_PASSWORD'; label='快捷掃碼解鎖碼'},
            @{n='ALTAR_MANTRA';        label='破陣真言'})) {
            $v = $vals[$pair.n]
            if (-not $v) { [System.Windows.MessageBox]::Show("「$($pair.label)」還沒填。","請檢查"); return }
            if ($v -match "[ `'`"\\]") { [System.Windows.MessageBox]::Show("「$($pair.label)」不能含有空格或引號。","請檢查"); return }
            if ($v.Length -lt 6)     { [System.Windows.MessageBox]::Show("「$($pair.label)」太短了，至少 6 個字。","請檢查"); return }
            if ($pair.n -eq 'ALTAR_MANTRA' -and $v -notmatch '^\d{6}$') { [System.Windows.MessageBox]::Show("「破陣真言」必須是 6 位數字（例如 384625）。","請檢查"); return }
        }
        $r = [System.Windows.MessageBox]::Show("確定要改密碼並立即上線網站嗎？`n`n改完線上的密碼就會變成新的值。","確認",'YesNo','Question')
        if ($r -ne 'Yes') { return }

        if (-not (Ensure-Auth)) { return }

        $btn.IsEnabled = $false; $btn.Content = "⏳ 處理中…（約 1-2 分鐘）"
        $status.Text = "正在儲存並部署，請不要關閉視窗…"; $win.UpdateLayout()

        Write-Secrets -Values $vals -Old $cur

        $ok = Invoke-Deploy -RepoRoot $root -Message '更換密碼（視窗版）' -CommitUser 'Spencer-F3D' -CommitEmail 'kanhf28@gmail.com'
        $btn.Content = "💾 儲存並上線網站"; $btn.IsEnabled = $true
        if ($ok) {
            $status.Text = "✅ 完成！密碼已更新，網站已上線。"
            [System.Windows.MessageBox]::Show("✅ 完成！密碼已更新，網站已上線。`n`n線上網址：`nhttps://spencer-f3d.github.io/Christmas-party-game/`n`n（瀏覽器有快取時請重新整理頁面）","完成")
        } else {
            $status.Text = "密碼已存好，但上線可能還在進行 —— 稍後重新整理網頁確認。"
        }
    } catch {
        $win.FindName('SaveBtn').Content = "💾 儲存並上線網站"
        $win.FindName('SaveBtn').IsEnabled = $true
        $win.FindName('Status').Text = "❌ 失敗：$($_.Exception.Message)"
        [System.Windows.MessageBox]::Show("發生錯誤：`n$($_.Exception.Message)","錯誤")
    }
})

$win.ShowDialog() | Out-Null
