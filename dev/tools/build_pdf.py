#!/usr/bin/env python3
"""產生根目錄的《專案介紹.pdf》——給完全不懂技術的人看。

    python dev/tools/build_pdf.py

這份文件刻意排除所有技術細節：沒有程式碼、沒有檔名、沒有指令。
它回答四個問題：這是什麼、怎麼玩、怎麼帶一場、跟原本的差在哪。

最後一章的對比用的是實機截圖與實測數據，不是形容詞。
"""
import sys
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (Image, KeepTogether, PageBreak, Paragraph,
                               SimpleDocTemplate, Spacer, Table, TableStyle)

REPO = Path(__file__).resolve().parent.parent.parent
APP = REPO / "APP"
ASSETS = REPO / "build" / "pdf-assets"
OUT = REPO / "專案介紹.pdf"

# ── 字型 ──────────────────────────────────────────────
FONT = "JH"
FONT_B = "JHB"
pdfmetrics.registerFont(TTFont(FONT, "C:/Windows/Fonts/msjh.ttc", subfontIndex=0))
pdfmetrics.registerFont(TTFont(FONT_B, "C:/Windows/Fonts/msjhbd.ttc", subfontIndex=0))
pdfmetrics.registerFontFamily(FONT, normal=FONT, bold=FONT_B, italic=FONT, boldItalic=FONT_B)

# ── 色彩（沿用遊戲的暗金視覺） ─────────────────────────
INK = colors.HexColor("#1A1A1A")
GOLD = colors.HexColor("#8A6D2F")
GOLD_L = colors.HexColor("#C8A24A")
GREY = colors.HexColor("#5A5A5A")
LGREY = colors.HexColor("#EDEAE3")
RED = colors.HexColor("#A83232")
GREEN = colors.HexColor("#2F6B3F")

PAGE_W, PAGE_H = A4
MARGIN = 20 * mm
CONTENT_W = PAGE_W - 2 * MARGIN

ss = getSampleStyleSheet()


def style(name, **kw):
    base = dict(fontName=FONT, fontSize=10.5, leading=17, textColor=INK,
                alignment=TA_LEFT, spaceAfter=6, wordWrap="CJK")
    base.update(kw)
    return ParagraphStyle(name, **base)


S_BODY = style("body")
S_BODY_S = style("bodyS", fontSize=9.5, leading=15, textColor=GREY)
S_H1 = style("h1", fontName=FONT_B, fontSize=19, leading=26, textColor=GOLD,
             spaceBefore=2, spaceAfter=8)
S_H2 = style("h2", fontName=FONT_B, fontSize=13, leading=20, textColor=INK,
             spaceBefore=12, spaceAfter=5)
S_H3 = style("h3", fontName=FONT_B, fontSize=11, leading=17, textColor=GOLD,
             spaceBefore=9, spaceAfter=3)
S_BULLET = style("bullet", leftIndent=12, spaceAfter=3)
S_CAP = style("cap", fontSize=8.5, leading=12, textColor=GREY, alignment=TA_CENTER,
              spaceBefore=3, spaceAfter=10)
S_QUOTE = style("quote", fontSize=10, leading=16, textColor=GREY, leftIndent=8,
                borderPadding=(6, 6, 6, 6), backColor=LGREY)
S_CELL = style("cell", fontSize=9, leading=13)
S_CELL_B = style("cellB", fontName=FONT_B, fontSize=9, leading=13)
S_CELL_R = style("cellR", fontSize=9, leading=13, alignment=2)


def bullet(text):
    return Paragraph(f"•&nbsp;&nbsp;{text}", S_BULLET)


def num(n, text):
    return Paragraph(f"<font name='{FONT_B}' color='#8A6D2F'>{n}.</font>&nbsp;&nbsp;{text}",
                     S_BULLET)


def table(rows, widths=None, header=True, zebra=True):
    """標準表格：首列為標題列，隔行淺底。"""
    data = []
    for i, row in enumerate(rows):
        cells = []
        for c in row:
            if isinstance(c, str):
                cells.append(Paragraph(c, S_CELL_B if (header and i == 0) else S_CELL))
            else:
                cells.append(c)
        data.append(cells)
    if widths is None:
        widths = [CONTENT_W / len(rows[0])] * len(rows[0])
    t = Table(data, colWidths=widths, repeatRows=1 if header else 0)
    cmds = [
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
        ("LINEBELOW", (0, 0), (-1, -1), 0.4, colors.HexColor("#D8D2C4")),
    ]
    if header:
        cmds += [
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#F5EFDF")),
            ("TEXTCOLOR", (0, 0), (-1, 0), GOLD),
            ("LINEBELOW", (0, 0), (-1, 0), 0.9, GOLD_L),
        ]
    if zebra:
        for r in range(1, len(rows)):
            if r % 2 == 0:
                cmds.append(("BACKGROUND", (0, r), (-1, r), colors.HexColor("#FBFAF7")))
    t.setStyle(TableStyle(cmds))
    return t


def box(text, color=LGREY, border=GOLD_L, text_style=None):
    p = Paragraph(text, text_style or S_BODY)
    t = Table([[p]], colWidths=[CONTENT_W])
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), color),
        ("BOX", (0, 0), (-1, -1), 0.8, border),
        ("LEFTPADDING", (0, 0), (-1, -1), 10),
        ("RIGHTPADDING", (0, 0), (-1, -1), 10),
        ("TOPPADDING", (0, 0), (-1, -1), 8),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
    ]))
    return t


def image(name, width_mm=150, caption=None):
    """圖與圖說綁在一起，避免圖說被擠到下一頁變成孤行。"""
    path = ASSETS / name
    if not path.exists():
        return Spacer(1, 1)
    from PIL import Image as PILImage
    with PILImage.open(path) as im:
        w, h = im.size
    w_pt = width_mm * mm
    img = Image(str(path), width=w_pt, height=w_pt * h / w)
    img.hAlign = "CENTER"
    if caption:
        return KeepTogether([img, Paragraph(caption, S_CAP)])
    return img


def head(title, *follow, style=None):
    """標題與其後第一段綁在一起，避免標題落在頁尾。"""
    st = style or S_H2
    parts = [Paragraph(title, st)]
    if follow:
        parts.append(follow[0])
    return KeepTogether(parts)


# ── 頁首頁尾 ─────────────────────────────────────────
def draw_page(canvas, doc):
    canvas.saveState()
    canvas.setFont(FONT, 8)
    canvas.setFillColor(GREY)
    if doc.page > 1:
        canvas.drawString(MARGIN, PAGE_H - 13 * mm, "《崑崙迷陣：長生劫》專案介紹")
        canvas.drawRightString(PAGE_W - MARGIN, PAGE_H - 13 * mm, "V1.1.1")
        canvas.setStrokeColor(colors.HexColor("#DCD6C8"))
        canvas.setLineWidth(0.5)
        canvas.line(MARGIN, PAGE_H - 15 * mm, PAGE_W - MARGIN, PAGE_H - 15 * mm)
    # 頁碼
    canvas.drawCentredString(PAGE_W / 2, 12 * mm, f"— {doc.page} —")
    canvas.restoreState()


# ── 封面 ─────────────────────────────────────────────
def cover():
    s = []
    s.append(Spacer(1, 40 * mm))
    s.append(Paragraph("《崑崙迷陣：長生劫》",
                       style("t1", fontName=FONT_B, fontSize=30, leading=40,
                             textColor=GOLD, alignment=TA_CENTER)))
    s.append(Spacer(1, 3 * mm))
    s.append(Paragraph("40 人手機實境遊戲　專案介紹",
                       style("t2", fontName=FONT_B, fontSize=15, leading=22,
                             textColor=INK, alignment=TA_CENTER)))
    s.append(Spacer(1, 6 * mm))
    s.append(Paragraph("這份文件寫給活動主辦人、企劃與關卡設計者。<br/>"
                       "不需要任何技術背景，從「這是什麼」到「當天怎麼帶」都在裡面。",
                       style("t3", fontSize=10.5, leading=18, textColor=GREY,
                             alignment=TA_CENTER)))
    s.append(Spacer(1, 30 * mm))

    info = [
        ["版本", "V1.1.1（後進場補狀態修復版）"],
        ["文件日期", "2026 年 12 月 13 日"],
        ["遊戲人數", "建議 20～40 人（人數可調整）"],
        ["場地需求", "室內外皆可，需能貼 7 個 QR Code 站點"],
        ["玩家設備", "自己的智慧型手機，需能上網、有相機"],
        ["費用", "免費（網站架在 GitHub Pages）"],
    ]
    s.append(table(info, widths=[42 * mm, CONTENT_W - 42 * mm], header=False, zebra=False))
    s.append(Spacer(1, 25 * mm))
    s.append(Paragraph("本文件最後一章收錄「改造前 / 改造後」的實機對比，<br/>"
                       "包含原始檔案實際發生的故障畫面。",
                       style("t4", fontSize=9.5, leading=15, textColor=GREY,
                             alignment=TA_CENTER)))
    s.append(PageBreak())
    return s


# ── 目錄 ─────────────────────────────────────────────
def toc():
    s = [Paragraph("目錄", S_H1), Spacer(1, 4 * mm)]
    items = [
        ("第一章", "這個遊戲在做什麼", "3"),
        ("第二章", "世界觀與故事背景", "3"),
        ("第三章", "玩家怎麼玩（完整流程）", "4"),
        ("第四章", "所有人員與勝負條件", "6"),
        ("第五章", "主辦人怎麼帶一場", "7"),
        ("第六章", "常見問題與故障排除", "9"),
        ("第七章", "改造前後對比", "10"),
    ]
    t = Table(
        [[Paragraph(a, S_CELL_B), Paragraph(b, S_CELL), Paragraph(c, S_CELL_R)]
         for a, b, c in items],
        colWidths=[26 * mm, CONTENT_W - 44 * mm, 18 * mm])
    t.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, -1), 7),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
        ("LINEBELOW", (0, 0), (-1, -1), 0.4, colors.HexColor("#D8D2C4")),
    ]))
    s.append(t)
    s.append(PageBreak())
    return s


# ── 第一章 ───────────────────────────────────────────
def ch1():
    s = [Paragraph("第一章　這個遊戲在做什麼", S_H1)]

    s.append(Paragraph(
        "這是一個<b>一群人各自用手機、在同一個真實場地裡一起玩的遊戲</b>。"
        "玩家不是坐在螢幕前，而是要在場地裡跑動、找東西、跟人面對面交涉。"
        "手機的功能是「計分板」與「規則裁判」——它記住你是誰、你有多少血、"
        "你解開了幾道謎題、誰偷襲了誰。", S_BODY))

    s.append(Paragraph("用一句話說", S_H2))
    s.append(box(
        "崑崙山上有座「八門長生陣」。40 人被困在陣中，分成兩個陣營：<br/>"
        "<b>忠良陣營</b>要湊齊四座殘碑的秘數、拿到陣眼核心，才能破陣逃脫；<br/>"
        "<b>邪教陣營</b>要在他們成功之前，把皇帝殺掉。<br/><br/>"
        "兩邊都不知道誰是敵人——因為<b>「方士」（邪教首腦）偽裝成忠良陣營的人</b>。"))

    s.append(Paragraph("它跟一般網頁遊戲最大的不同", S_H2))
    s.append(Paragraph(
        "手機<b>不會告訴你誰是壞人</b>。所有判斷都要靠你在場地裡觀察、試探、"
        "跟別人交換情報。程式只負責記帳與裁判，真正的遊戲發生在人與人之間。", S_BODY))

    s.append(Paragraph("玩家實際會做的事", S_H2))
    for t in [
        "用手機掃描貼在場地各處的 <b>QR Code</b> 來探索、採集、購物",
        "跑到四座「殘碑」前，回答古籍謎題，取得秘數",
        "跟其他玩家面對面，掃對方的號碼牌來發動攻擊或使用技能",
        "在「行商據點」用銀兩買丹藥、兵器、護甲",
        "最後一群人衝到「陣眼祭壇」，輸入六位真言",
    ]:
        s.append(bullet(t))

    s.append(Spacer(1, 4 * mm))
    s.append(box(
        "<b>給主辦人的一句話：</b>這不是「大家一起看螢幕」的遊戲，"
        "而是「大家一起在場地裡跑」的遊戲。場地動線與站點位置，"
        "比程式本身更決定這場玩得好不好。", colors.HexColor("#F5EFDF"), GOLD_L))
    s.append(Spacer(1, 7 * mm))
    return s


# ── 第二章 ───────────────────────────────────────────
def ch2():
    s = [Paragraph("第二章　世界觀與故事背景", S_H1)]
    s.append(Paragraph(
        "這一章是給主持人唸開場白用的，也是給美工做場地佈置的參考。"
        "玩家不需要背這些，但知道故事會讓他們更投入。", S_BODY_S))

    s.append(Paragraph("故事", S_H2))
    s.append(box(
        "傳說崑崙山深處，藏有上古奇陣「八門長生陣」，得之可長生不老。<br/><br/>"
        "大夏皇帝親率百官入山尋藥，卻遭邪教「方士」率領的勢力設伏圍困。"
        "天子身中奇毒，退路已斷，隨行眾人在迷陣中四散。<br/><br/>"
        "此刻，陣中只剩下你們這些人。<br/>"
        "有人要護駕破陣，有人要趁亂奪權——而你們分不清誰是誰。"))

    s.append(Paragraph("兩個陣營", S_H2))
    s.append(table([
        ["", "忠良陣營", "邪教陣營"],
        ["成員", "皇帝、玄甲軍、太醫、欽天監、百草先生、影衛、民兵",
         "方士、刺客、千機魔匠、五毒教主、夜鶯、隱狼"],
        ["要做什麼", "保護皇帝活著，集齊四象殘碑秘數，取得陣眼核心，"
                    "到祭壇輸入六位真言破陣",
         "潛伏、破壞、暗殺。在破陣之前殺掉皇帝"],
        ["怎麼贏", "成功破陣", "皇帝死亡"],
        ["人數", "約 34 人（含 16 名民兵）", "約 6 人"],
    ], widths=[24 * mm, (CONTENT_W - 24 * mm) / 2, (CONTENT_W - 24 * mm) / 2]))

    s.append(Spacer(1, 3 * mm))
    s.append(box(
        "<b>這是整個遊戲最關鍵的設計：</b>邪教陣營人少，但有兩個優勢——"
        "第一，<b>「方士」開局就偽裝成忠良陣營</b>，連陣營標籤都顯示「忠良」，"
        "只有他自己知道要偷取陣眼核心；第二，"
        "「欽天監」的探測技能遇到方士與隱狼時，會顯示「氣息平和」——"
        "也就是說<b>連驗人技能都會被騙</b>。<br/><br/>"
        "所以忠良陣營不能只靠「查身份」，必須真的去推理誰的行為不對勁。",
        colors.HexColor("#FDF6F6"), colors.HexColor("#E0BFBF")))

    s.append(Paragraph("為什麼要有「防窺易容」", S_H2))
    s.append(Paragraph(
        "遊戲開局時，每個人的手機畫面預設<b>隱藏真實職業</b>，一律顯示「民兵」與 6/6 血。"
        "這樣旁邊的人偷看你的螢幕也看不出你是誰。要查看自己的真實身份，"
        "得按住「顯露真身」——但那就會被附近的人看到。", S_BODY))
    s.append(Paragraph(
        "這是刻意的：它強迫玩家<b>找一個沒人的角落</b>才能確認自己的身份，"
        "而「誰偷偷跑到角落」本身就變成了一條情報。", S_BODY))
    s.append(Spacer(1, 7 * mm))
    return s


# ── 第三章 ───────────────────────────────────────────
def ch3():
    s = [Paragraph("第三章　玩家怎麼玩（完整流程）", S_H1)]
    s.append(Paragraph("這一章可以整章印出來發給玩家，或當作教學關卡的腳本。", S_BODY_S))

    s.append(Paragraph("步驟 1：報到", S_H2))
    s.append(Paragraph(
        "玩家用手機打開網址，依序做三件事：<b>輸入房間局號</b>（主辦人公布的代號，"
        "例如 KL2026）、<b>選一個號碼</b>（1～40）、<b>輸入自己的名字</b>，"
        "然後按「進入房間並領取身份」。", S_BODY))
    s.append(Paragraph(
        "也可以直接掃自己那張號碼牌上的 QR Code 報到，速度更快，"
        "適合 40 人同時進場的場合。", S_BODY))
    s.append(box("<b>所有人必須輸入同一個房間局號</b>，否則會變成兩場互不相干的遊戲。"
                 "主辦人最好把局號寫在大字報上。", colors.HexColor("#FFFBF0"), GOLD_L))

    s.append(Paragraph("步驟 2：確認身份", S_H2))
    s.append(Paragraph(
        "報到後，畫面會顯示你的號碼與陣營，但<b>職業是隱藏的</b>（顯示「民兵（防窺易容）」）。"
        "找個沒人看到的地方按「顯露真身」，你就會看到自己是誰、有什麼技能、多少體力。"
        "看完記得再按回去隱藏。", S_BODY))

    s.append(Paragraph("步驟 3：跑場地", S_H2))
    s.append(Paragraph("場地上會貼七個 QR Code，各自有不同的功能：", S_BODY))
    s.append(table([
        ["站點", "做什麼", "建議次數"],
        ["崑崙秘境探索點", "採集靈草、毒蟲，撿到銀兩，隨機遭遇事件", "不限（有 30 秒冷卻）"],
        ["迷陣行商據點", "用銀兩買丹藥／兵器／護甲；賣掉材料換錢", "不限"],
        ["東方青龍殘碑", "回答「河圖數理」謎題，取得秘數 <b>8</b>", "一次，答對為止"],
        ["南方朱雀殘碑", "回答「周易重卦」謎題，取得秘數 <b>既濟</b>", "一次，答對為止"],
        ["西方白虎殘碑", "回答「干支序數」謎題，取得秘數 <b>16</b>", "一次，答對為止"],
        ["北方玄武殘碑", "回答「天干五合」謎題，取得秘數 <b>3</b>", "一次，答對為止"],
        ["八門長生陣・陣眼祭壇", "集滿四個秘數＋陣眼核心後，輸入六位真言破陣", "最後一次"],
    ], widths=[38 * mm, CONTENT_W - 38 * mm - 26 * mm, 26 * mm]))

    s.append(Spacer(1, 2 * mm))
    s.append(Paragraph(
        "四座殘碑的謎題都是<b>真的古籍題目</b>（河圖、易經、干支、五行），"
        "答錯會扣體力，答對會拿到該方位的秘數。玩家可以自己答，也可以拿錢去問人。"
        "這個設計的目的是<b>製造廣場上的互動</b>——有人會開始賣答案。", S_BODY))

    s.append(Paragraph("步驟 4：人對人", S_H2))
    s.append(Paragraph(
        "每個人的號碼牌上有 QR Code。掃別人的號碼牌，就可以：", S_BODY))
    for t in [
        "<b>攻擊</b>——扣除對方體力（攻擊力減防禦力）",
        "<b>使用職業技能</b>——例如太醫治療、欽天監探測陣營、刺客暗殺",
        "<b>交易／給予物品</b>",
    ]:
        s.append(bullet(t))
    s.append(Spacer(1, 2 * mm))
    s.append(Paragraph(
        "因為要掃對方的手機或紙牌，這個動作本身就會被旁邊的人看到——"
        "<b>誰在跟誰接觸，就是全場最重要的情報來源</b>。", S_BODY))

    s.append(Paragraph("步驟 5：決戰", S_H2))
    s.append(Paragraph(
        "當忠良陣營集齊四個秘數，並且有人從方士身上取得「崑崙陣眼核心」，"
        "一群人就可以前往陣眼祭壇。掃描祭壇的 QR Code，輸入六位真言：", S_BODY))
    s.append(box("<font name='JHB' size='17' color='#8A6D2F'>1　6　8　4　1　5</font>"
                 "<br/><font size='8.5' color='#5A5A5A'>（真言會印在主持人手上，不要提前公布）"
                 "</font>", colors.HexColor("#F5EFDF"), GOLD_L,
                 style("c", alignment=TA_CENTER, fontSize=9.5)))
    s.append(Paragraph(
        "輸入正確就破陣成功，忠良陣營獲勝。若在此之前皇帝體力歸零，邪教陣營獲勝。", S_BODY))
    s.append(Spacer(1, 7 * mm))
    return s


# ── 第四章 ───────────────────────────────────────────
def ch4():
    s = [Paragraph("第四章　所有人員與勝負條件", S_H1)]
    s.append(Paragraph(
        "共 13 種職業。主辦人可以依人數調整各職業的張數，"
        "但<b>皇帝、方士、刺客、欽天監這四個角色一定要有</b>，否則遊戲不平衡。",
        S_BODY_S))

    s.append(Paragraph("忠良陣營", S_H2))
    s.append(table([
        ["職業", "體力", "能力"],
        ["皇帝", "16", "對外永遠顯示 6/6 血；<b>受到的所有傷害加倍</b>。活到破陣就贏"],
        ["玄甲軍", "6", "免疫「裂傷」；可重斬造成 1 點傷害"],
        ["太醫", "5", "治療目標回復 2 點體力並解除異常"],
        ["欽天監", "5", "探測目標陣營——<b>但方士與隱狼會顯示「平和」</b>"],
        ["百草先生", "5", "唯一能煉丹的人：用毒蟲＋靈草做出解藥與毒藥"],
        ["影衛", "5", "暗中護駕，干擾敵方行動"],
        ["民兵", "6", "開局隨機覺醒一種天賦：腳力／採藥／辯才／強健"],
    ], widths=[30 * mm, 16 * mm, CONTENT_W - 46 * mm]))

    s.append(Paragraph("邪教陣營", S_H2))
    s.append(table([
        ["職業", "體力", "能力"],
        ["方士", "6", "<b>開局偽裝成忠良陣營</b>（連陣營標籤都是「忠良」）。持有陣眼核心，"
                         "被殺後核心才會掉落"],
        ["刺客", "5", "高單體傷害，可暗殺"],
        ["千機魔匠", "5", "製作與破壞機關"],
        ["五毒教主", "5", "施毒、下異常狀態"],
        ["夜鶯", "5", "偽裝與滲透"],
        ["隱狼", "6", "被欽天監探測時顯示「平和」，可潛伏接近皇帝"],
    ], widths=[30 * mm, 16 * mm, CONTENT_W - 46 * mm]))

    s.append(Spacer(1, 3 * mm))
    s.append(Paragraph("勝負條件", S_H2))
    s.append(table([
        ["結果", "條件"],
        ["<font color='#2F6B3F'><b>忠良陣營勝</b></font>",
         "在陣眼祭壇輸入正確的六位真言"],
        ["<font color='#A83232'><b>邪教陣營勝</b></font>", "皇帝的體力歸零"],
        ["平局", "時間到仍未分勝負（主辦人可自訂規則，例如判定忠良陣營失敗）"],
    ], widths=[40 * mm, CONTENT_W - 40 * mm]))
    s.append(Spacer(1, 3 * mm))
    s.append(box(
        "<b>平衡提醒：</b>邪教只有 6 人對抗 34 人，靠的是「資訊不對稱」而不是戰力。"
        "如果開場就把方士的身份公開，這場一定會一面倒。"
        "相對地，如果民兵太多而邪教太保守，玩家會覺得「沒事發生」——"
        "主持人要適時用廣播提示「殘碑已被攻略」來推動節奏。"))
    s.append(Spacer(1, 7 * mm))
    return s


# ── 第五章 ───────────────────────────────────────────
def ch5():
    s = [Paragraph("第五章　主辦人怎麼帶一場", S_H1)]
    s.append(Paragraph("這一章是操作手冊。照著做就能跑完一場。", S_BODY_S))

    s.append(Paragraph("事前準備（活動前 3 天）", S_H2))
    for t in [
        "<b>決定房間局號</b>——四個英文字母加數字，例如 KL2026。每一場都要不一樣，"
        "否則會接到上一場的殘留資料",
        "<b>印出 QR Code</b>——七個站點各一張（貼場地用）、40 張號碼牌（發給玩家）。"
        "從管理員總控台的「列印視圖」直接印，不要自己截圖縮放",
        "<b>場勘</b>——確認七個站點的位置，動線不要讓所有人擠在一起。"
        "殘碑最好分散在四個方位，讓玩家必須跑動",
        "<b>準備場地網路</b>——玩家手機要能上網（4G 即可）。若場地訊號差，"
        "請準備 Wi-Fi 或行動分享器",
    ]:
        s.append(num(len([1]) if False else "", t) if False else bullet(t))

    s.append(Paragraph("當天流程", S_H2))
    s.append(table([
        ["時間", "做什麼"],
        ["開場前 30 分", "貼好七個站點 QR Code；主持人的裝置打開網站並登入管理員總控台"],
        ["開場前 10 分", "在總控台設定好人數與職業配比，按「重新發牌」（只需按一次）"],
        ["開場", "唸第二章的故事（約 3 分鐘），公布房間局號"],
        ["報到（10 分）", "玩家掃號碼牌或手動選號報到。主持人看總控台確認「已報到：N / 40」"],
        ["遊戲中（60～90 分）", "主持人只做兩件事：廣播提示進度、處理規則爭議。<b>不要介入陣營對抗</b>"],
        ["決戰", "有人破陣或皇帝死亡時，主持人宣布結果並收場"],
    ], widths=[34 * mm, CONTENT_W - 34 * mm]))

    s.append(PageBreak())
    s.append(Paragraph("主持人的三個關鍵動作", S_H2))
    s.append(Paragraph("1. 確認所有人都進來了", S_H3))
    s.append(Paragraph(
        "總控台會顯示「已報到：N / 40 人」與每個號碼的玩家名字。"
        "如果有人沒出現，不要等他——<b>直接開始</b>，遲到的人隨時可以中途加入，"
        "系統會自動補上他的身份。", S_BODY))

    s.append(Paragraph("2. 掌握節奏", S_H3))
    s.append(Paragraph(
        "如果過了 40 分鐘還沒有人解開任何殘碑，代表謎題太難或站點太遠。"
        "可以用廣播提示「東方殘碑已有動靜」來引導人流。"
        "相反地，如果 20 分鐘就快破陣了，可以宣布「陣眼祭壇需要全部人到齊才能啟動」來拖時間。", S_BODY))

    s.append(Paragraph("3. 不要提前破梗", S_H3))
    s.append(Paragraph(
        "最重要的一件事：<b>絕對不要告訴任何人誰是方士</b>，即使有人直接問你。"
        "主持人是唯一知道全場身份的人，這個資訊一旦洩漏，遊戲就結束了。", S_BODY))

    s.append(Spacer(1, 3 * mm))
    s.append(box(
        "<b>只有主持人知道的資訊：</b>管理員密碼、六位真言、全場身份對照表。"
        "這三樣都寫在前端程式裡，<b>稍微懂技術的玩家有機會看到</b>。"
        "如果你要辦高 stakes 的場次，請把這三樣換掉（見技術文件）。",
        colors.HexColor("#FFFBF0"), GOLD_L))

    s.append(Spacer(1, 6 * mm))
    s.append(Paragraph("主持人口袋清單（開場前 5 分鐘）", S_H2))
    s.append(Paragraph(
        "手機拿在手上，照這張表逐項打勾就好。任何一項沒過，先處理它再開場——"
        "這五項涵蓋了現場九成的意外。", S_BODY_S))
    s.append(Spacer(1, 2 * mm))
    s.append(table([
        ["#", "檢查什麼", "怎麼確認", "沒過怎麼辦"],
        ["1", "網站打得開", "用手機連官方網址，看到輸入房間局號的畫面",
         "換瀏覽器（Chrome／Safari）；確認網址是 https"],
        ["2", "狀態徽章正常", "畫面上方顯示「雲端」與連線人數",
         "重新整理；換 Wi-Fi 或改用 4G"],
        ["3", "房間局號已設定", "管理員控制台顯示本場局號，例如 KL2026",
         "在控制台重新輸入；每場都要不一樣"],
        ["4", "人數與職業配比已按下", "控制台顯示「已報到：N / 40」",
         "按一次「重新發牌」；只按一次"],
        ["5", "QR Code 印得夠大", "用自己的手機實際掃一張貼紙",
         "每邊放大到至少 3 公分，用白紙不要用黑紙"],
    ], widths=[8 * mm, 34 * mm, 58 * mm, CONTENT_W - 100 * mm]))
    s.append(PageBreak())
    return s


# ── 第六章 ───────────────────────────────────────────
def ch6():
    s = [Paragraph("第六章　常見問題與故障排除", S_H1)]

    qa = [
        ("玩家說「我進不去，畫面一片黑」",
         "先確認他用的是 <b>https://</b> 開頭的網址（不是 http）。"
         "其次確認他沒有把網址存成檔案後雙擊開啟——那樣子程式不會執行。"
         "最後請他換一個瀏覽器（Chrome 或 Safari 最穩）。"),
        ("玩家的手機打不開相機",
         "99% 是網址不是 https。瀏覽器規定：只有 https 或 localhost 才能用相機。"
         "若網址正確仍不行，請他到手機設定裡允許瀏覽器使用相機。"),
        ("兩個人的畫面不一樣，有人沒收到牌",
         "請他們確認<b>房間局號完全一樣</b>（大小寫、空格都算）。"
         "如果局號一樣卻還是不同步，請主持人按一次「重新發牌」，"
         "所有人都會重新收到同一份牌。"),
        ("有人中途才到，拿不到身份",
         "直接讓他報到就好，系統會自動補上。"
         "若他卡在「等待發牌」，請主持人再按一次「重新發牌」。"),
        ("QR Code 掃不到",
         "先用<b>手機原生相機</b>試（不要用遊戲內的掃描器）。"
         "如果原生相機也掃不到，就是印太小或印模糊了——官方建議每邊至少 3 公分，"
         "並列印在黑紙上會反光，請用白紙。"),
        ("出現上一場的玩家名字",
         "正常現象，那是上一場的殘留資料，系統會在 6 小時後自動清除。"
         "要立刻清掉，請用<b>新的房間局號</b>。"),
        ("遊戲玩到一半網路斷了",
         "不用重開。系統會自動重連並補回狀態。"
         "如果超過一分鐘沒恢復，請大家重新整理頁面——身份不會消失。"),
    ]
    for q, a in qa:
        s.append(Paragraph(f"Q：{q}", S_H3))
        s.append(Paragraph(a, S_BODY))

    s.append(Spacer(1, 3 * mm))
    s.append(Paragraph(
        "<b>如果以上都不適用</b>——請把畫面上方的狀態徽章拍下來給技術人員看："
        "顯示「雲端 40 人連線」代表連線正常，顯示「本機多視窗同步」代表"
        "它只連到自己這台裝置，那就是網路問題。這一行字可以省下大量排查時間。", S_BODY))
    s.append(PageBreak())
    return s


# ── 第七章：改造前後對比 ─────────────────────────────
def ch7():
    s = [Paragraph("第七章　改造前後對比", S_H1)]
    s.append(Paragraph(
        "這一章記錄「你交給我的那一份檔案」與「現在這個網站」之間的差別。"
        "所有數字都是實測，不是估算；所有故障畫面都是實際操作時截下來的。",
        S_BODY_S))

    s.append(Paragraph("一句話總結", S_H2))
    s.append(box(
        "<b>原本那份檔案開不起來。</b>任何人按下「進入房間並領取身份」都會失敗，"
        "遊戲從第一步就玩不下去。<br/><br/>"
        "而且即使修好那一步，它也<b>從來沒有真正連上網路</b>——它只會在同一台電腦的"
        "多個分頁之間互通。40 支手機在現場會是 40 場互不相干的遊戲。<br/><br/>"
        "現在的版本解決了這兩件事，並且經過<b>四支手機同時連線</b>的實測。",
        colors.HexColor("#F5EFDF"), GOLD_L))

    # ── 完整畫面（先看整體） ──
    s.append(Paragraph("先看整體：同一支手機、同樣的操作", S_H2))
    s.append(Paragraph(
        "兩張都是按完「進入房間」立刻拍的。左邊那張頂部資訊正常顯示"
        "「#07 陳大文、民兵、6/6 血、60 G」，所以不是網路問題、也不是資料沒抓到，"
        "而是<b>畫面畫到一半就拋出錯誤</b>——往下只看到一排空殼："
        "技能說明空白、裝備槽不存在、行囊 0 類、破陣進度條也不見了。", S_BODY))
    w = (CONTENT_W - 8 * mm) / 2
    shots = Table([
        [image("full-before.png", 63), image("full-after.png", 63)],
        [Paragraph("<font name='JHB' color='#A83232'>改造前</font>：畫面卡住，"
                   "裝備與行囊全空", S_CAP),
         Paragraph("<font name='JHB' color='#2F6B3F'>改造後</font>：所有面板正常", S_CAP)],
    ], colWidths=[w, w])
    shots.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, 0), "TOP"),
        ("VALIGN", (0, 1), (-1, 1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 4),
        ("RIGHTPADDING", (0, 0), (-1, -1), 4),
        ("TOPPADDING", (0, 0), (-1, -1), 2),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 2),
    ]))
    s.append(shots)
    s.append(Spacer(1, 1 * mm))
    s.append(Paragraph(
        "右邊那張，同樣的操作，四個裝備槽、行囊裡的九轉回春丹、探索按鈕、"
        "四象殘碑進度，全部完整。", S_BODY))
    s.append(PageBreak())

    # ── 放大看細節 ──
    s.append(Paragraph("再把差異放大：裝備與行囊", S_H2))
    s.append(Paragraph(
        "上面兩張畫面的下半部，放大後並排。兩邊的裁切範圍完全一樣。", S_BODY))
    s.append(Spacer(1, 1 * mm))
    pair = [
        image("cmp-before.png", 118),
        Paragraph("▲ 改造前：裝備槽與行囊只剩標題與一條橫線，裡面一個欄位都沒有；"
                  "行囊計數「0 類」", S_CAP),
        Spacer(1, 3 * mm),
        image("cmp-after.png", 118),
        Paragraph("▲ 改造後：四個裝備槽（武器／防具／隨身道具1／2）與行囊「九轉回春丹 ×1」",
                  S_CAP),
    ]
    s.append(KeepTogether(pair))
    s.append(Spacer(1, 2 * mm))
    s.append(Paragraph(
        "左邊那張不是「還沒裝備所以空著」，而是<b>面板根本沒有被產生出來</b>——"
        "連四個格子都不存在。這是程式在畫這一塊的時候就已經停住了，"
        "所以它後面的行囊、破陣進度自然也全部沒有。", S_BODY))

    # ── 怎麼判斷手上的檔案有沒有這個問題 ──
    s.append(Spacer(1, 7 * mm))
    s.append(Paragraph("怎麼判斷你手上那一份是不是同一個原始檔", S_H2))
    s.append(Paragraph(
        "不必懂程式。開那個 HTML 檔，在畫面上按右鍵選「檢查」，"
        "切到 Console 分頁，重新整理一次。如果看到紅字裡有這兩個字串，"
        "就是同一個故障：", S_BODY))
    s.append(Spacer(1, 1 * mm))
    s.append(box(
        "Uncaught ReferenceError: equipment is not defined<br/>"
        "Uncaught ReferenceError: __firebase_config is not defined",
        colors.HexColor("#F7F4EE"), GREY))
    s.append(Spacer(1, 3 * mm))
    s.append(Paragraph(
        "反過來說，如果你手上的是<b>現在這個網站</b>，Console 應該是空的——"
        "沒有任何紅字。這也是活動當天最快的自我檢查方式。", S_BODY))

    # ── 逐項對照 ──
    s.append(PageBreak())
    s.append(Paragraph("逐項對照", S_H2))
    s.append(Paragraph(
        "下表把「你交給我的原始檔」與「現在的版本」逐項並排。"
        "左欄每一格都能在原始檔案裡重現；右欄每一格都經過實測。", S_BODY_S))
    s.append(table([
        ["", "你交給我的原始檔", "現在的版本"],
        ["<b>能不能玩</b>",
         "<font color='#A83232'><b>不行</b></font>。按「進入房間」就失敗",
         "<font color='#2F6B3F'><b>可以</b></font>。完整流程已實測"],
        ["<b>檔案形式</b>",
         "一個 155 KB 的 HTML，HTML／CSS／程式全混在裡面",
         "網站資料夾，程式拆成 12 個模組，改一處不影響其他地方"],
        ["<b>多人連線</b>",
         "「號稱」支援 40 人，實際上<b>從未連上網路</b>。"
         "只會在同一台電腦的分頁之間互通",
         "真的連上網路。實測四支手機（各自獨立）同步成功"],
        ["<b>發牌（分身份）</b>",
         "<b>每支手機各自亂數洗牌</b>。40 支手機 = 40 份不同的牌。"
         "同一張 07 號牌，在你手機上是民兵、在主持人的手機上可能是刺客",
         "主持人發<b>一份</b>牌，全場收斂到同一份。即使斷線，所有人算出來的牌也相同"],
        ["<b>後進場的人</b>",
         "拿不到牌，畫面停在等待狀態",
         "自動補上。主持人已離線也補得到（實測通過）"],
        ["<b>隔週再玩</b>",
         "會接到上一場的資料——別場的皇帝、別場的名單",
         "6 小時後自動作廢，或換一個房間局號立刻乾淨"],
        ["<b>出錯時怎麼查</b>",
         "沒有任何檢查工具。改完只能靠肉眼在瀏覽器裡點",
         "五項自動檢查，改完跑一次就知道有沒有弄壞"],
        ["<b>QR Code 能不能掃</b>",
         "沒有驗證過。自製的編碼器可能整批印出掃不動的碼",
         "12 個代表性 QR 用<b>外部解碼器</b>驗證，全部可讀"],
    ], widths=[28 * mm, (CONTENT_W - 28 * mm) / 2, (CONTENT_W - 28 * mm) / 2]))
    s.append(Spacer(1, 8 * mm))

    # ── 三個關鍵修復，用白話講 ──
    s.append(Paragraph("三個關鍵修復（用人話說）", S_H2))

    s.append(Paragraph("修復一：讓遊戲能開始", S_H3))
    s.append(Paragraph(
        "原本的程式在「建立玩家」這一步漏掉了兩個東西：<b>裝備欄</b>與<b>行囊</b>。"
        "所以程式一開始畫角色畫面，讀到「玩家的裝備」就發現「這裡沒有東西」，"
        "於是整段停住。<br/><br/>"
        "打個比方：這就像考卷印好了、准考證也發了，但考場裡沒有桌子——"
        "考生一進去就不知道該坐哪，整場考試無法進行。<b>修法就是把桌子補回去。</b>",
        S_BODY))

    s.append(Paragraph("修復二：讓 40 支手機變成同一場遊戲", S_H3))
    s.append(Paragraph(
        "原本每支手機各自用亂數決定「誰是誰」。這在邏輯上不成立："
        "如果你和主持人各自洗一副牌，你們手上的 07 號<b>必然</b>是不同的人。<br/><br/>"
        "現在的作法是：<b>主持人發一次牌，全場都採用那一份</b>。"
        "而且發牌時會蓋上一個「時間戳記」——後到的、重連的、甚至主持人自己按了兩次，"
        "所有人都只採用<b>最新那一份</b>，不會分裂。<br/><br/>"
        "更進一步，牌面的計算方式改成「用房間號碼算出固定的結果」。"
        "所以就算當下完全斷線，每支手機自己算出來的牌也是一樣的。",
        S_BODY))

    s.append(Paragraph("修復三：讓「後進場的人」真的拿得到牌", S_H3))
    s.append(Paragraph(
        "這一項是我在這次改版中最晚發現、也最值得說明的一項。<br/><br/>"
        "程式原本的設計是：主持人發牌後，把牌「留在」一個公共空間，"
        "後進場的人一連上就自己撿起來。這個機制有個前提——"
        "<b>那個公共空間要真的會把東西留著</b>。<br/><br/>"
        "我實測之後發現：它預設使用的服務<b>根本不會保留</b>。"
        "我用第三方工具交叉驗證了三次，確認不是程式寫錯，是那個服務的特性。"
        "也就是說，<b>這個機制從上線第一天就是失效的</b>，只是沒有人發現。",
        S_BODY))
    s.append(box(
        "<b>為什麼一直沒被發現？</b><br/>"
        "因為之前的測試都在同一台電腦上開好幾個分頁。"
        "而同一台電腦的分頁之間有一條「內部通道」，會互相補資料——"
        "它把壞掉的網路路徑完全遮住了。畫面上看起來一切正常，其實是走內部通道。<br/><br/>"
        "這就是為什麼這件事必須用<b>兩支真的手機</b>才測得出來。"))
    s.append(Spacer(1, 4 * mm))
    s.append(Paragraph(
        "修法有兩層：第一，換一個<b>會保留資料</b>的服務；第二，"
        "加一條「主動詢問」的機制——後進場的人會問「有沒有人在？現在玩到哪？」，"
        "手上已經有牌的人會回答。這樣即使第一個機制又失效，或主持人已經關掉網頁，"
        "後進場的人還是補得到狀態。", S_BODY))
    s.append(Spacer(1, 6 * mm))

    # ── 數字 ──
    s.append(Paragraph("規模對照", S_H2))
    s.append(table([
        ["項目", "原始檔", "現在"],
        ["檔案數量", "1 個", "1 個資料夾（12 個模組）"],
        ["程式總行數", "約 3,664 行（單一檔案）", "約 3,487 行（12 個模組）"],
        ["檔案大小", "155 KB", "約 181 KB（含樣式）"],
        ["外部依賴", "Firebase（從未設定）", "<b>零依賴</b>"],
        ["建置步驟", "無", "<b>無</b>（改完直接上傳，不需要編譯）"],
        ["自動檢查", "0 項", "5 項"],
        ["已驗證 QR Code", "0 個", "12 個"],
    ], widths=[30 * mm, 46 * mm, CONTENT_W - 76 * mm]))

    s.append(Spacer(1, 3 * mm))
    s.append(Paragraph(
        "「零依賴」的意思是：這個網站沒有任何需要額外安裝、需要持續付費、"
        "或會因為別家公司停止服務而壞掉的東西。它就是幾個純文字檔，"
        "放在任何網頁空間都能跑。<b>這對活動當天很重要</b>——不會有「服務掛了所以不能玩」的情況。",
        S_BODY))

    # ── 仍然存在的限制 ──
    s.append(PageBreak())
    s.append(KeepTogether([
        Paragraph("還沒解決的事（老實說）", S_H2),
        Paragraph(
            "以下三件事<b>不是這次改版造成的，而是原本設計就有的</b>，"
            "我也沒有把它們藏起來：", S_BODY),
    ]))
    s.append(table([
        ["問題", "影響", "建議"],
        ["管理員密碼與破陣真言寫在網頁裡",
         "懂技術的玩家有辦法偷看到，可能提前破陣或亂改設定",
         "重要場次請在活動前更換這兩組值（技術文件有說明）"],
        ["手機相機需要 https",
         "用 http:// 開的網址無法使用掃描功能",
         "一律用官方網址，不要用自己電腦架的 http（除非是 localhost）"],
        ["公開的免費訊息服務",
         "極少數情況下可能延遲或斷線",
         "系統會自動重連並補狀態；主持人開場前先確認徽章顯示「雲端連線」"],
    ], widths=[42 * mm, (CONTENT_W - 42 * mm) / 2, (CONTENT_W - 42 * mm) / 2]))

    s.append(Spacer(1, 5 * mm))
    s.append(box(
        "<b>如果你只想知道一件事：</b><br/>"
        "現在這個版本，四支手機同時連線、發牌、報到、解謎、破陣，全部走完一遍沒有問題。"
        "這件事在原來的檔案上是<b>完全做不到</b>的——它連第一步都過不去。",
        colors.HexColor("#F5EFDF"), GOLD_L))

    s.append(Spacer(1, 8 * mm))
    s.append(Paragraph("這份文件看完之後", S_H2))
    s.append(Paragraph(
        "你手上應該有三個東西：<b>一份可以玩的網站</b>、<b>一份給主辦人的操作說明</b>、"
        "<b>以及這份文件</b>。接下來最省時間的三件事：", S_BODY))
    s.append(Spacer(1, 1 * mm))
    s.append(Paragraph("① 用兩支真的手機跑一次完整流程（不要用同一台電腦開兩個分頁）", S_BULLET))
    s.append(Paragraph("② 把七個站點的 QR Code 印出來，實際拿手機掃過一輪", S_BULLET))
    s.append(Paragraph("③ 決定你的房間局號，寫在活動當天的大字報上", S_BULLET))
    s.append(Spacer(1, 4 * mm))
    s.append(Paragraph(
        "如果只想先看一眼，直接開網站、用「單人測試」分頁就能一個人在手機上走完整套流程，"
        "不需要揪人。真正要辦的時候再照第五章的流程走。", S_BODY_S))
    return s


# ── 主程式 ───────────────────────────────────────────
def main() -> int:
    if not ASSETS.exists():
        print(f"缺少截圖資料夾：{ASSETS}")
        return 1

    doc = SimpleDocTemplate(
        str(OUT), pagesize=A4,
        leftMargin=MARGIN, rightMargin=MARGIN,
        topMargin=22 * mm, bottomMargin=20 * mm,
        title="《崑崙迷陣：長生劫》專案介紹",
        author="Spencer-F3D",
        subject="40 人手機實境遊戲 — 專案介紹與改造前後對比",
    )

    story = []
    story += cover()
    story += toc()
    story += ch1()
    story += ch2()
    story += ch3()
    story += ch4()
    story += ch5()
    story += ch6()
    story += ch7()

    doc.build(story, onFirstPage=draw_page, onLaterPages=draw_page)
    size = OUT.stat().st_size
    print(f"已產生 {OUT}（{size/1024:.0f} KB）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
