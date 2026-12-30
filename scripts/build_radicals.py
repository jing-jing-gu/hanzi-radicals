#!/usr/bin/env python3
"""Build public/js/lib/radicals-data.js: all 214 Kangxi/Chinese radicals,
each with up to 10 most frequent Simplified Chinese characters and example words.
"""

from __future__ import annotations

import json
import re
import unicodedata
import zipfile
from collections import defaultdict
from pathlib import Path

from pypinyin import Style, pinyin
from wordfreq import get_frequency_dict

ROOT = Path(__file__).resolve().parent.parent
UNIHAN_ZIP = Path("C:/Users/debby/repos/hanzi-cards/.cache/Unihan.zip")
DECK_DATA = Path("C:/Users/debby/repos/hanzi-cards/public/js/lib/deck-data.js")
WORDS_DATA = Path("C:/Users/debby/repos/hanzi-cards/public/js/lib/words-data.js")
OUT_PATH = ROOT / "public/js/lib/radicals-data.js"

# Stroke/component radicals whose archaic character reading confuses learners.
OMIT_RADICAL_PINYIN = {2, 3, 4, 6, 8, 13, 14, 17, 20, 22, 23, 26, 28, 54, 58, 59, 60, 162}
NOISE_SENSE = re.compile(r"radical\b|\(Cant\.\)|^(a )?surname$", re.IGNORECASE)

# Common positional / simplified radical display forms and Chinese names.
# Radicals not listed here default to their standard character + "部".
RADICAL_META: dict[int, tuple[str, str]] = {
    1: ("一", "一字旁"),
    2: ("丨", "竖"),
    3: ("丶", "点"),
    4: ("丿", "撇"),
    5: ("乙", "乙字旁"),
    6: ("亅", "竖钩"),
    7: ("二", "二字旁"),
    8: ("亠", "京字头"),
    9: ("人 / 亻", "单人旁"),
    10: ("儿", "儿字底"),
    11: ("入", "入字旁"),
    12: ("八", "八字旁"),
    13: ("冂", "同字框"),
    14: ("冖", "秃宝盖"),
    15: ("冫", "两点水"),
    16: ("几", "几字旁"),
    17: ("凵", "凶字框"),
    18: ("刀 / 刂", "立刀旁"),
    19: ("力", "力字旁"),
    20: ("勹", "包字头"),
    21: ("匕", "匕字旁"),
    22: ("匚", "三框栏"),
    24: ("十", "十字旁"),
    25: ("卜", "卜字旁"),
    26: ("卩", "单耳旁"),
    27: ("厂", "厂字旁"),
    28: ("厶", "私字旁"),
    29: ("又", "又字旁"),
    30: ("口", "口字旁"),
    31: ("囗", "国字框"),
    32: ("土", "提土旁"),
    33: ("士", "士字旁"),
    36: ("夕", "夕字旁"),
    37: ("大", "大字旁"),
    38: ("女", "女字旁"),
    39: ("子", "子字旁"),
    40: ("宀", "宝盖头"),
    41: ("寸", "寸字旁"),
    42: ("小", "小字头"),
    44: ("尸", "尸字头"),
    46: ("山", "山字旁"),
    47: ("川", "川字旁"),
    48: ("工", "工字旁"),
    49: ("己", "己字旁"),
    50: ("巾", "巾字旁"),
    51: ("干", "干字旁"),
    52: ("幺", "幺字旁"),
    53: ("广", "广字旁"),
    54: ("廴", "建之旁"),
    56: ("弋", "弋字旁"),
    57: ("弓", "弓字旁"),
    58: ("彐", "雪字底"),
    59: ("彡", "三撇旁"),
    60: ("彳", "双人旁"),
    61: ("心 / 忄", "竖心旁"),
    62: ("戈", "戈字旁"),
    63: ("户", "户字头"),
    64: ("手 / 扌", "提手旁"),
    66: ("攴 / 攵", "反文旁"),
    67: ("文", "文字旁"),
    68: ("斗", "斗字旁"),
    69: ("斤", "斤字旁"),
    70: ("方", "方字旁"),
    72: ("日", "日字旁"),
    73: ("曰", "冒字头"),
    74: ("月", "月字旁"),
    75: ("木", "木字旁"),
    76: ("欠", "欠字旁"),
    77: ("止", "止字旁"),
    78: ("歹", "歹字旁"),
    80: ("毋", "毋字旁"),
    81: ("比", "比字旁"),
    82: ("毛", "毛字旁"),
    84: ("气", "气字头"),
    85: ("水 / 氵", "三点水"),
    86: ("火 / 灬", "火字旁"),
    87: ("爪 / 爫", "爪字头"),
    88: ("父", "父字头"),
    91: ("片", "片字旁"),
    92: ("牙", "牙字旁"),
    93: ("牛 / 牜", "牛字旁"),
    94: ("犬 / 犭", "反犬旁"),
    96: ("玉 / 王", "王字旁"),
    97: ("瓜", "瓜字旁"),
    98: ("瓦", "瓦字旁"),
    99: ("甘", "甘字旁"),
    100: ("生", "生字旁"),
    101: ("用", "用字旁"),
    102: ("田", "田字旁"),
    104: ("疒", "病字旁"),
    106: ("白", "白字旁"),
    107: ("皮", "皮字旁"),
    108: ("皿", "皿字底"),
    109: ("目", "目字旁"),
    110: ("矛", "矛字旁"),
    111: ("矢", "矢字旁"),
    112: ("石", "石字旁"),
    113: ("示 / 礻", "示字旁"),
    115: ("禾", "禾木旁"),
    116: ("穴", "穴宝盖"),
    117: ("立", "立字旁"),
    118: ("竹 / ⺮", "竹字头"),
    119: ("米", "米字旁"),
    120: ("纟", "绞丝旁"),
    121: ("缶", "缶字旁"),
    122: ("网 / 罒", "四字头"),
    123: ("羊", "羊字旁"),
    124: ("羽", "羽字旁"),
    125: ("老", "老字头"),
    126: ("而", "而字旁"),
    127: ("耒", "耒字旁"),
    128: ("耳", "耳字旁"),
    130: ("肉 / 月", "月字旁(肉)"),
    131: ("臣", "臣字旁"),
    132: ("自", "自字旁"),
    133: ("至", "至字旁"),
    134: ("臼", "臼字旁"),
    135: ("舌", "舌字旁"),
    137: ("舟", "舟字旁"),
    138: ("艮", "艮字旁"),
    139: ("色", "色字旁"),
    140: ("艹", "草字头"),
    141: ("虍", "虎字头"),
    142: ("虫", "虫字旁"),
    143: ("血", "血字旁"),
    144: ("行", "行字框"),
    145: ("衣 / 衤", "衣字旁"),
    146: ("西 / 覀", "西字头"),
    147: ("见", "见字旁"),
    148: ("角", "角字旁"),
    149: ("讠", "言字旁"),
    150: ("谷", "谷字旁"),
    151: ("豆", "豆字旁"),
    152: ("豕", "豕字旁"),
    154: ("贝", "贝字旁"),
    155: ("赤", "赤字旁"),
    156: ("走", "走字旁"),
    157: ("足 / ⻊", "足字旁"),
    158: ("身", "身字旁"),
    159: ("车", "车字旁"),
    160: ("辛", "辛字旁"),
    161: ("辰", "辰字旁"),
    162: ("辶", "走之旁"),
    163: ("阝(右)", "右耳旁"),
    164: ("酉", "酉字旁"),
    166: ("里", "里字旁"),
    167: ("钅", "金字旁"),
    168: ("长", "长字旁"),
    169: ("门", "门字框"),
    170: ("阝(左)", "左耳旁"),
    172: ("隹", "隹字旁"),
    173: ("雨", "雨字头"),
    174: ("青", "青字旁"),
    175: ("非", "非字旁"),
    176: ("面", "面字旁"),
    177: ("革", "革字旁"),
    178: ("韦", "韦字旁"),
    180: ("音", "音字旁"),
    181: ("页", "页字旁"),
    182: ("风", "风字旁"),
    183: ("飞", "飞字旁"),
    184: ("饣", "食字旁"),
    185: ("首", "首字旁"),
    186: ("香", "香字旁"),
    187: ("马", "马字旁"),
    188: ("骨", "骨字旁"),
    189: ("高", "高字旁"),
    191: ("鬥", "斗字框"),
    194: ("鬼", "鬼字旁"),
    195: ("鱼", "鱼字旁"),
    196: ("鸟", "鸟字旁"),
    197: ("卤", "卤字旁"),
    198: ("鹿", "鹿字旁"),
    199: ("麦", "麦字旁"),
    200: ("麻", "麻字头"),
    201: ("黄", "黄字旁"),
    203: ("黑", "黑字旁"),
    208: ("鼠", "鼠字旁"),
    209: ("鼻", "鼻字旁"),
    210: ("齐", "齐字旁"),
    211: ("齿", "齿字旁"),
    212: ("龙", "龙字旁"),
    213: ("龟", "龟字旁"),
}


def compact_meaning(definition: str) -> str:
    text = re.sub(r"\s+", " ", definition.replace("|", "/")).strip()
    senses = [s.strip() for s in text.split(";") if s.strip()]
    senses = [s for s in senses if not NOISE_SENSE.search(s)] or senses
    out = ""
    for sense in senses:
        candidate = f"{out}; {sense}" if out else sense
        if out and len(candidate) > 40:
            break
        out = candidate
    return out or definition[:40]


def main() -> None:
    # 1. Load Unihan fields.
    wanted = {"kTGH", "kTGHZ2013", "kMandarin", "kDefinition", "kRSUnicode"}
    fields: dict[str, dict[str, str]] = defaultdict(dict)
    with zipfile.ZipFile(UNIHAN_ZIP) as zf:
        for name in zf.namelist():
            for raw in zf.read(name).decode("utf-8").splitlines():
                if raw.startswith("#") or not raw.strip():
                    continue
                parts = raw.split("\t")
                if len(parts) == 3 and parts[1] in wanted:
                    fields[chr(int(parts[0][2:], 16))][parts[1]] = parts[2]

    # 2. Load existing 3000-deck & curated words for best beginner readings/words.
    deck_text = DECK_DATA.read_text("utf-8")
    m = re.search(r'export const DECK_DATA = "(.*)";', deck_text)
    existing_deck: dict[str, tuple[str, list[str], str]] = {}
    for line in m.group(1).split("\\n"):
        h, p, o, mean = line.split("|")
        existing_deck[h] = (p, [p] + (o.split(" ") if o else []), mean)

    words_text = WORDS_DATA.read_text("utf-8")
    existing_words: dict[str, dict[str, str]] = {}
    for line in words_text.splitlines():
        lm = re.match(r'^\s*"(.)":\s*(\{.*\}),?\s*$', line)
        if lm:
            existing_words[lm.group(1)] = json.loads(lm.group(2))

    # 3. Compute wordfreq character frequencies + candidate compound words.
    freqs = get_frequency_dict("zh", "best")
    char_freq: dict[str, float] = defaultdict(float)
    for word, f in freqs.items():
        for ch in word:
            char_freq[ch] += f

    tgh_chars = {ch for ch, f in fields.items() if "kTGH" in f}

    # Group kTGH characters by Kangxi radical (1..214).
    by_rad: dict[int, list[str]] = defaultdict(list)
    for ch in tgh_chars:
        tok = fields[ch].get("kRSUnicode", "").split()[0]
        if tok:
            rad_num = int(tok.split(".")[0].rstrip("'"))
            by_rad[rad_num].append(ch)

    # Sort each radical's characters by frequency descending, preferring chars in existing_deck.
    rad_chars: dict[int, list[str]] = {}
    selected_chars: set[str] = set()
    for rnum in range(1, 215):
        pool = by_rad.get(rnum, [])
        pool.sort(key=lambda c: (0 if c in existing_deck else 1, -char_freq.get(c, 0.0)))
        chosen = pool[:10]
        if chosen:
            rad_chars[rnum] = chosen
            selected_chars.update(chosen)

    # 4. Build readings & meanings for all selected characters.
    char_info: dict[str, tuple[str, list[str], str]] = {}
    for ch in selected_chars:
        if ch in existing_deck:
            char_info[ch] = existing_deck[ch]
        else:
            f = fields[ch]
            rs = []
            for tok in f.get("kTGHZ2013", "").split():
                r = unicodedata.normalize("NFC", tok.split(":", 1)[1])
                if r not in rs:
                    rs.append(r)
            km = unicodedata.normalize("NFC", f.get("kMandarin", "").split()[0]) if f.get("kMandarin") else ""
            if not rs:
                rs = [km] if km else [unicodedata.normalize("NFC", pinyin(ch, style=Style.TONE)[0][0])]
            primary = km if km in rs else rs[0]
            ordered = [primary] + [r for r in rs if r != primary]
            meaning = compact_meaning(f.get("kDefinition", "")) or ch
            char_info[ch] = (primary, ordered, meaning)

    # 5. Find example words for characters not yet in existing_words (or missing readings).
    char_words: dict[str, dict[str, str]] = {ch: dict(existing_words.get(ch, {})) for ch in selected_chars}
    needed_pairs = {
        (ch, r)
        for ch in selected_chars
        for r in char_info[ch][1]
        if r not in char_words[ch]
    }
    if needed_pairs:
        word_cands = [
            (w, f)
            for w, f in freqs.items()
            if 2 <= len(w) <= 4 and any(ch in selected_chars for ch in w) and all(ch in tgh_chars for ch in w)
        ]
        word_cands.sort(key=lambda item: (0 if len(item[0]) == 2 else 1 if len(item[0]) == 3 else 2, -item[1]))
        for w, _f in word_cands:
            if not needed_pairs:
                break
            if not any(ch in selected_chars and any((ch, r) in needed_pairs for r in char_info[ch][1]) for ch in w):
                continue
            pys = pinyin(w, style=Style.TONE, heteronym=False)
            for idx, ch in enumerate(w):
                if ch not in selected_chars:
                    continue
                py = unicodedata.normalize("NFC", pys[idx][0])
                if (ch, py) in needed_pairs:
                    char_words[ch][py] = w
                    needed_pairs.remove((ch, py))

    # 6. Assemble RADICALS and CHARACTERS.
    rad_list = []
    char_list = []
    for rnum in range(1, 215):
        chars = rad_chars.get(rnum)
        if not chars:
            continue
        base_char = unicodedata.normalize("NFKC", chr(0x2F00 + rnum - 1))
        disp, cname = RADICAL_META.get(rnum, (base_char, f"{base_char}字旁"))
        rf = fields.get(base_char, {})
        rpy = "" if rnum in OMIT_RADICAL_PINYIN else (
            unicodedata.normalize("NFC", rf.get("kMandarin", "").split()[0]) if rf.get("kMandarin") else unicodedata.normalize("NFC", pinyin(base_char, style=Style.TONE)[0][0])
        )
        rmean = "vertical stroke" if rnum == 2 else (compact_meaning(rf.get("kDefinition", "")) or base_char)
        rid = f"r{rnum:03d}"
        rad_list.append({
            "id": rid,
            "num": rnum,
            "radical": disp,
            "name": cname,
            "pinyin": rpy,
            "meaning": rmean,
            "chars": chars,
        })
        for ch in chars:
            primary, readings, meaning = char_info[ch]
            char_list.append({
                "id": f"{rid}:{ch}",
                "radicalId": rid,
                "hanzi": ch,
                "pinyin": primary,
                "readings": readings,
                "meaning": meaning,
                "words": char_words.get(ch, {}),
            })

    content = (
        "// GENERATED by scripts/build_radicals.py from Unihan + wordfreq + pypinyin.\n"
        f"// Complete set of {len(rad_list)} Chinese radicals, up to 10 most frequent standard characters each.\n"
        f"export const RADICALS = {json.dumps(rad_list, ensure_ascii=False, indent=2)};\n\n"
        f"export const CHARACTERS = {json.dumps(char_list, ensure_ascii=False, indent=2)};\n"
    )
    OUT_PATH.write_text(content, encoding="utf-8")
    print(f"Wrote {len(rad_list)} radicals, {len(char_list)} characters to {OUT_PATH}")


if __name__ == "__main__":
    main()
