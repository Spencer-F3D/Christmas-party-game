# 崑崙迷陣・部署工具（零依賴：Windows 10/11 全新電腦雙擊即用）
# ①換密碼.bat 與 ②上線網站.bat 都呼叫這裡的共用邏輯。

# ── 共用：確保 git 可用（沒有就自動下載免安裝 MinGit 到工具資料夾）──
function Ensure-Git {
    if (Get-Command git -ErrorAction SilentlyContinue) { return $true }
    $tools = Join-Path $env:LOCALAPPDATA 'KunlunTools'
    $gitExe = Join-Path $tools 'MinGit\cmd\git.exe'
    if (-not (Test-Path $gitExe)) {
        $zip = Join-Path $env:TEMP 'MinGit.zip'
        $url = 'https://github.com/git-for-windows/git/releases/download/v2.56.1.windows.2/MinGit-2.56.1.2-64-bit.zip'
        try {
            Write-Host "第一次使用：正在下載 Git 工具（約 50MB，只需一次）…"
            [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
            Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing
            $expectedSha256 = 'e9a9cad9be796c049d2bf709aadb728d85615011675b8e0c67548bda66f30d28'
            $actualSha256 = (Get-FileHash -Path $zip -Algorithm SHA256).Hash.ToLowerInvariant()
            if ($actualSha256 -ne $expectedSha256) {
                Remove-Item $zip -Force -ErrorAction SilentlyContinue
                Write-Host "[!] MinGit 壓縮檔 SHA-256 校驗失敗（預期 $expectedSha256，實際 $actualSha256）。" -ForegroundColor Red
                return $false
            }
            Expand-Archive -Path $zip -DestinationPath (Join-Path $tools 'MinGit') -Force
            Remove-Item $zip -Force
        } catch {
            Write-Host "[!] 下載 Git 失敗：$($_.Exception.Message)" -ForegroundColor Red
            Write-Host "    請確認電腦能上網，再重試一次。"
            return $false
        }
    }
    $env:PATH = (Join-Path $tools 'MinGit\cmd') + ';' + $env:PATH
    return $true
}

# ── 共用：確保 GitHub 授權（PAT 存在 Windows 認證管理員，沒有就問一次）──
function Ensure-Auth {
    $target = 'KunlunDeploy:github.com'
    $stored = cmdkey /list:$target 2>$null | Select-String 'Target' -Quiet
    if (-not $stored) {
        Write-Host ""
        Write-Host "══════════════════════════════════════════════════" -ForegroundColor Yellow
        Write-Host "  第一次使用需要授權（只需一次，之後都自動）"        -ForegroundColor Yellow
        Write-Host "══════════════════════════════════════════════════" -ForegroundColor Yellow
        Write-Host "請貼上專案負責人給你的「GitHub 權杖（token）」。"
        Write-Host "（一串英數字，例如 ghp_xxxx…；不會顯示在螢幕上）"
        $sec = Read-Host -AsSecureString 'GitHub 權杖'
        $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
        $token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
        if (-not $token) { Write-Host "[!] 沒有輸入權杖。" -ForegroundColor Red; return $false }
        # 用最小權限的方式驗證：存到 Windows 認證管理員（控制台可隨時刪除）
        cmdkey /generic:$target /user:'Spencer-F3D' /pass:$token | Out-Null
        Write-Host "✓ 已記住授權（存在 Windows 認證管理員）。" -ForegroundColor Green
    }
    # 把 PAT 餵給 git credential approve —— git push 時會自動用
    $token2 = Read-StoredToken
    if ($token2) {
        $credText = "protocol=https`nhost=github.com`nusername=Spencer-F3D`npassword=$token2`n"
        $credText | & (Get-Command git).Source credential approve 2>$null | Out-Null
    }
    return $true
}

# 讀回 Windows 認證管理員裡的 token（git credential fill 會回 password=...）
function Read-StoredToken {
    $target = 'KunlunDeploy:github.com'
    # cmdkey 無法讀回密碼 —— 用 PowerShell 的 CredRead P/Invoke
    Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class CredMan {
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    public static extern bool CredRead(string target, int type, int flags, out IntPtr credPtr);
    [DllImport("advapi32.dll")]
    public static extern void CredFree(IntPtr cred);
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct CREDENTIAL {
        public int Flags; public int Type; public string TargetName; public string Comment;
        public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
        public int CredentialBlobSize; public IntPtr CredentialBlob; public int Persist;
        public int AttributeCount; public IntPtr Attributes; public string TargetAlias; public string UserName;
    }
    public static string Read(string target) {
        IntPtr p;
        if (!CredRead(target, 1, 0, out p)) return null;
        var c = (CREDENTIAL)Marshal.PtrToStructure(p, typeof(CREDENTIAL));
        var buf = new byte[c.CredentialBlobSize];
        Marshal.Copy(c.CredentialBlob, buf, 0, buf.Length);
        CredFree(p);
        var s = System.Text.Encoding.UTF8.GetString(buf);
        return s.Replace("\0", "");
    }
}
"@
    return [CredMan]::Read($target)
}

# ── 共用：執行部署（git add/commit/push + 輪詢 Actions）──
function Invoke-Deploy {
    param([string]$RepoRoot, [string]$Message, [string]$CommitUser, [string]$CommitEmail)
    Push-Location $RepoRoot
    $prevEap = $ErrorActionPreference
    # PowerShell 5.1 在 $ErrorActionPreference='Stop' 時，會把原生指令（git）寫到 stderr 的
    # 正常訊息（例如 LF/CRLF 警告、git push 進度）當成終止例外。改為 Continue 並嚴格檢查 $LASTEXITCODE。
    $ErrorActionPreference = 'Continue'
    try {
        git add -A 2>&1 | Out-Null
        if ($LASTEXITCODE -ne 0) { throw 'git add 失敗' }
        $hasChanges = (git status --porcelain | Out-String).Trim() -ne ''
        if (-not $hasChanges) { Write-Host '沒有新的改動，直接推送現有內容…' }
        git -c "user.name=$CommitUser" -c "user.email=$CommitEmail" commit -q -m $Message 2>&1 | Out-Null
        if ($LASTEXITCODE -ne 0 -and $hasChanges) { throw 'commit 失敗' }
        # push：優先用 Windows 認證管理員裡的 token（一次性 URL，不寫入任何設定）
        $token = Read-StoredToken
        $remoteUrl = git remote get-url origin
        if ($token -and $remoteUrl -match '^https://github\.com/(.+)\.git$') {
            $authUrl = "https://Spencer-F3D:$token@github.com/$($Matches[1]).git"
            $push = git push $authUrl HEAD 2>&1 | Out-String
            $push = $push -replace [regex]::Escape($token), '***'
        } else {
            $push = git push origin HEAD 2>&1 | Out-String
        }
        Write-Host $push.Trim()
        if ($LASTEXITCODE -ne 0) { throw "push 失敗：`n$push" }

        # 輪詢 GitHub Actions（公開 repo 匿名可查）
        Write-Host '已推送。等待 GitHub 部署（最多 180 秒）…'
        # 注意：判斷「部署失敗」的那一行不能 throw 在 try 裡面——它會被同層的
        # catch（原本用來吞網路抖動）一起吞掉，迴圈繼續跑，最後逾時還 return $true，
        # 操作者看到「部署成功」而網站其實掛了。這裡改用旗標帶出迴圈再 throw。
        $deployFailed = $false
        for ($i = 0; $i -lt 36; $i++) {
            Start-Sleep 5
            try {
                $runs = Invoke-RestMethod 'https://api.github.com/repos/Spencer-F3D/Christmas-party-game/actions/runs?per_page=1' -TimeoutSec 10
                $r = $runs.workflow_runs[0]
                if ($r.conclusion -eq 'success') { Write-Host '✅ 部署成功！' -ForegroundColor Green; return $true }
                if ($r.conclusion -eq 'failure' -or $r.conclusion -eq 'cancelled' -or $r.conclusion -eq 'timed_out') {
                    $deployFailed = $true
                    break
                }
                Write-Host "  … 部署中（$($r.status)）" -ForegroundColor DarkGray
            } catch { Write-Host "  … 查詢狀態中" -ForegroundColor DarkGray }
        }
        if ($deployFailed) { throw 'GitHub 部署失敗（到 repo 的 Actions 頁看詳情）' }
        # conclusion 為 null 代表工作流還在跑：逾時不是成功，回報 false 讓呼叫端
        # 顯示「可能還在進行」，而不是斬釘截鐵地說已上線。
        Write-Host '（等待逾時 —— 網站通常已在上線中，稍後重新整理頁面確認。）' -ForegroundColor Yellow
        return $false
    } finally {
        $ErrorActionPreference = $prevEap
        Pop-Location
    }
}
