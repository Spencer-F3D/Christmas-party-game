// 密碼與口令的單一來源。
//
// 這些碼本來就寫在前端（純靜態網站沒有後端可藏），任何玩家開 DevTools 都看得到，
// 防君子不防小人。它的作用是「讓不知道密碼的人不能誤觸主持人功能」，不是加密。
//
// 換密碼不要直接改這裡 —— 在 repo 根目錄執行：
//
//     python change_passwords.py                 # 互動輸入新密碼
//     python change_passwords.py --random       # 三個碼全部隨機生成
//     python change_passwords.py --show         # 只顯示目前的值
//
// 腳本會改這個檔案 + main.js / game.js 的比對處 + README 的文件記載，一次到位。
// 改完記得 commit + push，GitHub Pages 才會生效。

// ⚙️ 管理員總控台（主持人专用：配置人數、單人測試、血月、列印 QR、自檢）
export const ADMIN_PASSWORD = 'ismvolleyball';

// ⚡ 快捷掃碼解鎖（跳過遊戲內限制的測試掃碼模式）
export const CHEAT_SCAN_PASSWORD = 'xx97wcyq79';

// 🔥 八門長生陣破陣真言（6 位，忠良陣營的最終勝利碼）
export const ALTAR_MANTRA = '388593';
