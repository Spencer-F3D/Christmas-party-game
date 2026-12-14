// 靜態檢查：所有 import 的具名符號，是否真的由被 import 的模組 export？
//
// 為什麼需要這支腳本：ES module 的具名匯入若對不上，瀏覽器只會給一句
// "The requested module does not provide an export named 'X'"，整個頁面白屏，
// 而且錯誤訊息不含行號線索。手寫重構時最容易斷在這種地方，所以提交前先掃一遍。
//
// 這裡刻意用「跨行」的正則：import 常被折成多行（main.js 就是），
// 只認單行的檢查會整段跳過，等於沒檢查。
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// 模組在 APP/src/，本檔在 dev/tools/。
// 用 fileURLToPath 而非 URL.pathname：後者會把非 ASCII 資料夾名（本倉庫的
// 「長生劫」）百分比編碼成 %E9%95%B7…，導致 readdirSync 找不到目錄。
const dir = fileURLToPath(new URL('../../APP/src/', import.meta.url));
const files = fs.readdirSync(dir).filter(f => f.endsWith('.js'));

const exportsByFile = new Map();
for (const f of files) {
  const src = fs.readFileSync(path.join(dir, f), 'utf8');
  const names = new Set();
  for (const m of src.matchAll(/^export\s+(?:async\s+)?(?:function|class)\s+([A-Za-z0-9_$]+)/gm)) names.add(m[1]);
  for (const m of src.matchAll(/^export\s+(?:const|let|var)\s+([A-Za-z0-9_$]+)/gm)) names.add(m[1]);
  exportsByFile.set(f, names);
}

// import { a, b as c } from './x.js' —— 允許大括號內換行。
const IMPORT_RE = /^import\s+\{([\s\S]*?)\}\s+from\s+['"]\.\/([A-Za-z0-9_.-]+)['"]/gm;

function lineOf(src, index) {
  return src.slice(0, index).split('\n').length;
}

// 「有沒有用到」必須看程式碼，不能看註解與字串。
// 之前直接用 /\bname\b/ 掃全文，於是「註解裡提到某個名字」或「字串裡出現某個名字」
// 都會被當成已使用，真正的孤兒 import（改名後忘記刪）就永遠抓不到。
// 這裡把區塊註解、行註解、單／雙引號字串、樣板字串清成空白（保留換行與長度，
// 行號才不會跑掉），再做比對。粗略剝除對這個用途足夠，且不會誤判成語法錯誤。
function stripCommentsAndStrings(src) {
  let out = '';
  let i = 0;
  const n = src.length;
  while (i < n) {
    const ch = src[i];
    const next = src[i + 1];
    if (ch === '/' && next === '*') {
      const end = src.indexOf('*/', i + 2);
      const stop = end === -1 ? n : end + 2;
      out += src.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop;
    } else if (ch === '/' && next === '/') {
      const end = src.indexOf('\n', i);
      const stop = end === -1 ? n : end;
      out += ' '.repeat(stop - i);
      i = stop;
    } else if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < n) {
        if (src[j] === '\\') { j += 2; continue; }
        if (src[j] === ch) { j++; break; }
        j++;
      }
      out += src.slice(i, j).replace(/[^\n]/g, ' ');
      i = j;
    } else if (ch === '`') {
      // 樣板字串：字面部分清掉，但 ${ … } 裡的插值是真正的程式碼，
      // 必須原樣保留——否則 `${renderQrSvg(code)}` 這種用法會被誤報成孤兒 import。
      out += ' ';
      let j = i + 1;
      let literalStart = j;
      while (j < n) {
        if (src[j] === '\\') { j += 2; continue; }
        if (src[j] === '`') {
          out += src.slice(literalStart, j).replace(/[^\n]/g, ' ');
          j++;
          break;
        }
        if (src[j] === '$' && src[j + 1] === '{') {
          out += src.slice(literalStart, j).replace(/[^\n]/g, ' ');
          // 取出整個插值（含大括號），用同一支函式再清一次裡面的字串／註解。
          let depth = 0;
          let k = j + 1; // 指向 '{'
          while (k < n) {
            if (src[k] === '{') depth++;
            else if (src[k] === '}') { depth--; if (depth === 0) { k++; break; } }
            else if (src[k] === '"' || src[k] === "'") {
              const q = src[k]; k++;
              while (k < n) { if (src[k] === '\\') { k += 2; continue; } if (src[k] === q) { k++; break; } k++; }
              continue;
            }
            k++;
          }
          out += stripCommentsAndStrings(src.slice(j, k));
          j = k;
          literalStart = j;
          continue;
        }
        j++;
      }
      if (literalStart < j) out += src.slice(literalStart, j).replace(/[^\n]/g, ' ');
      i = j;
    } else {
      out += ch;
      i++;
    }
  }
  return out;
}

let problems = 0;
const unused = [];

for (const f of files) {
  const src = fs.readFileSync(path.join(dir, f), 'utf8');

  for (const m of src.matchAll(IMPORT_RE)) {
    const at = lineOf(src, m.index);
    const target = m[2];
    const wanted = m[1].split(',').map(s => s.trim().split(/\s+as\s+/)[0].trim()).filter(Boolean);
    const have = exportsByFile.get(target);

    if (!have) { console.log(`MISSING FILE   ${f}:${at} -> ./${target}`); problems++; continue; }
    for (const w of wanted) {
      if (!have.has(w)) { console.log(`MISSING EXPORT ${f}:${at}  ./${target} 沒有 export ${w}`); problems++; }
    }

    // 反向檢查：import 了卻沒用到，通常是改名後留下的孤兒。
    const body = stripCommentsAndStrings(src.replace(m[0], ''));
    for (const w of wanted) {
      if (!new RegExp(`\\b${w}\\b`).test(body)) unused.push(`${f}: ${w} (from ./${target})`);
    }
  }
}

// 反向檢查二：export 了卻沒有任何模組 import 它（index.html 直接用的除外）。
const allImports = new Set();
for (const f of files) {
  const src = fs.readFileSync(path.join(dir, f), 'utf8');
  for (const m of src.matchAll(IMPORT_RE)) {
    for (const w of m[1].split(',').map(s => s.trim().split(/\s+as\s+/)[0].trim())) if (w) allImports.add(w);
  }
}

if (unused.length) {
  console.log('— 未使用的 import（不影響執行，但代表可能是改名殘骸）—');
  unused.forEach(u => console.log('  ' + u));
}
console.log(problems === 0 ? 'OK: 所有具名 import 都有對應 export' : `FAIL: ${problems} 個問題`);
process.exit(problems === 0 ? 0 : 1);
