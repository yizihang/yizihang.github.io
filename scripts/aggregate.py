#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
次元雷达 · ACG News Radar
纯聚合抓取脚本：只收集、整理、链接回原文，不调用任何生成式 AI，不改写新闻内容。

用法:
    python3 scripts/aggregate.py                # 抓取并写入 data/news.json
    python3 scripts/aggregate.py --debug genshin,ww   # 仅调试指定来源，打印结果但不写文件
"""
from __future__ import annotations

import html
import json
import os
import queue
import re
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_FILE = ROOT / "data" / "news.json"
TZ = timezone(timedelta(hours=8))
NOW = datetime.now(TZ)
UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
)
MAX_ITEMS = 640
KEEP_DAYS = 150

# ---------------------------------------------------------------------------
# 来源注册表：新增来源只需在这里登记，并实现一个 fetch_xxx 函数
# ---------------------------------------------------------------------------
SOURCES = [
    {
        "id": "genshin", "name": "原神官网", "company": "米哈游", "game": "原神",
        "kind": "official", "home": "https://ys.mihoyo.com/main/news", "color": "#5b9dff",
    },
    {
        "id": "starrail", "name": "星穹铁道官网", "company": "米哈游", "game": "崩坏：星穹铁道",
        "kind": "official", "home": "https://sr.mihoyo.com/news", "color": "#8c7dff",
    },
    {
        "id": "zzz", "name": "绝区零官网", "company": "米哈游", "game": "绝区零",
        "kind": "official", "home": "https://zzz.mihoyo.com/main/news", "color": "#d7ff3f",
    },
    {
        "id": "bh3", "name": "崩坏3官网", "company": "米哈游", "game": "崩坏3",
        "kind": "official", "home": "https://www.bh3.com/news", "color": "#ff6b7a",
    },
    {
        "id": "bh2", "name": "崩坏学园2官网", "company": "米哈游", "game": "崩坏学园2",
        "kind": "official", "home": "https://www.benghuai.com/news/", "color": "#ff9bb0",
    },
    {
        "id": "tot", "name": "未定事件簿官网", "company": "米哈游", "game": "未定事件簿",
        "kind": "official", "home": "https://wd.mihoyo.com/m/information", "color": "#f2b8c6",
    },
    {
        "id": "planet", "name": "星布谷地官网", "company": "米哈游", "game": "星布谷地",
        "kind": "official", "home": "https://planet.mihoyo.com/news", "color": "#9be37d",
    },
    {
        "id": "wuwa", "name": "鸣潮官网", "company": "库洛游戏", "game": "鸣潮",
        "kind": "official", "home": "https://mc.kurogames.com/main/news", "color": "#42d6c8",
    },
    {
        "id": "pgr", "name": "战双帕弥什官网", "company": "库洛游戏", "game": "战双帕弥什",
        "kind": "official", "home": "https://pns.kurogames.com/news", "color": "#ff8a5b",
    },
    {
        "id": "arknights", "name": "明日方舟官网", "company": "鹰角网络", "game": "明日方舟",
        "kind": "official", "home": "https://ak.hypergryph.com/news", "color": "#f4f1e8",
    },
    {
        "id": "endfield", "name": "终末地官网", "company": "鹰角网络", "game": "明日方舟：终末地",
        "kind": "official", "home": "https://endfield.hypergryph.com/news", "color": "#ffd84d",
    },
    {
        "id": "re1999", "name": "重返未来：1999官网", "company": "深蓝互动", "game": "重返未来：1999",
        "kind": "official", "home": "https://re1999.movergames.com/news.html", "color": "#c7a6ff",
    },
    {
        "id": "onmyoji", "name": "阴阳师官网", "company": "网易", "game": "阴阳师",
        "kind": "official", "home": "https://yys.163.com/news/", "color": "#ffc857",
    },
    
    {
        "id": "yh", "name": "异环官网", "company": "完美世界", "game": "异环",
        "kind": "official", "home": "https://yh.wanmei.com/news/", "color": "#ff7ab8",
    },
    {
        "id": "yystv", "name": "游研社", "company": "行业媒体", "game": "行业",
        "kind": "media", "home": "https://www.yystv.cn/", "color": "#ff5c7a",
    },
    {
        "id": "youxichaguan", "name": "游戏茶馆", "company": "行业媒体", "game": "行业",
        "kind": "media", "home": "https://www.youxichaguan.com/", "color": "#f5a65b",
    },
    {
        "id": "gcores", "name": "机核", "company": "行业媒体", "game": "行业",
        "kind": "media", "home": "https://www.gcores.com/", "color": "#ffb547",
    },
    {
        "id": "gamelook", "name": "GameLook", "company": "行业媒体", "game": "行业",
        "kind": "media", "home": "http://www.gamelook.com.cn/", "color": "#ff7a59",
    },
    {
        "id": "gematsu", "name": "Gematsu", "company": "行业媒体", "game": "行业",
        "kind": "media", "home": "https://www.gematsu.com/", "color": "#f4cc4d",
    },
    {
        "id": "automaton", "name": "AUTOMATON WEST", "company": "行业媒体", "game": "行业",
        "kind": "media", "home": "https://automaton-media.com/en/", "color": "#8fd3ff",
    },
    {
        "id": "4gamer", "name": "4Gamer", "company": "行业媒体", "game": "行业",
        "kind": "media", "home": "https://www.4gamer.net/", "color": "#b6e34b",
    },
]
SOURCE_MAP = {s["id"]: s for s in SOURCES}

ACG_KEYWORDS = re.compile(
    r"原神|星穹|崩坏|崩壊|因缘精灵|星布谷地|绝区零|米哈游|米遊|鸣潮|鳴潮|库洛|庫洛|明日方舟|鹰角|鷹角|终末地|終末地|战双|戦双|恋与深空|無限暖暖|无限暖暖|暖暖|叠纸|重返未来|1999|碧蓝航线|碧藍航線|蓝色星原|藍色星原|少女前线|少前|阴阳师|陰陽師|幻塔|异环|異環|二重螺旋|白荆|光与夜|乙女|二次元|抽卡|二游|"
    r"Genshin|Honkai|Nexus Anima|Zenless|Wuthering|Punishing:? Gray Raven|Arknights|Endfield|Infinity Nikki|Love and Deepspace|Reverse:? 1999|Azur Promilia|Azur Lane|Girls'? Frontline|Blue Archive|NIKKE|Uma Musume|Fate/Grand Order|Granblue|Tower of Fantasy|Neverness to Everness|HoYoverse|miHoYo|Kuro Games|Hypergryph|Persona|Touhou|Konosuba|otome|visual novel|waifu|anime|anime-style|\banime\b|gacha|"
    r"スターレイル|ゼンゼロ|ミホヨ|鳴潮|明方舟|アークナイツ|エンドフィールド|パニシング|インフィニティニキ|勝利の女神|ブルーアーカイブ|アズールレーン|学園アイドルマスター|ウマ娘|グランブル",
    re.I,
)

# ---------------------------------------------------------------------------
# 基础工具
# ---------------------------------------------------------------------------
def http_get(url: str, headers: dict | None = None, timeout: int = 15, retries: int = 1) -> bytes:
    h = {
        "User-Agent": UA,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.8,*/*;q=0.7",
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.6,ja;q=0.4",
        "Accept-Encoding": "identity",
    }
    if headers:
        h.update(headers)
    last_err: Exception | None = None
    for attempt in range(retries + 1):
        try:
            req = urllib.request.Request(url, headers=h)
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.read()
        except Exception as exc:  # noqa: BLE001
            last_err = exc
            if attempt < retries:
                time.sleep(1.0 * (attempt + 1))
    raise last_err  # type: ignore[misc]


def http_post(url: str, data: bytes = b"", headers: dict | None = None, timeout: int = 15, retries: int = 1) -> bytes:
    h = {
        "User-Agent": UA,
        "Accept": "application/json,text/plain,*/*",
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.6",
        "Accept-Encoding": "identity",
        "X-Requested-With": "XMLHttpRequest",
    }
    if headers:
        h.update(headers)
    last_err: Exception | None = None
    for attempt in range(retries + 1):
        try:
            req = urllib.request.Request(url, data=data, headers=h, method="POST")
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.read()
        except Exception as exc:  # noqa: BLE001
            last_err = exc
            if attempt < retries:
                time.sleep(1.0 * (attempt + 1))
    raise last_err  # type: ignore[misc]


def http_text(url: str, headers: dict | None = None, timeout: int = 15, retries: int = 1) -> str:
    raw = http_get(url, headers=headers, timeout=timeout, retries=retries)
    for enc in ("utf-8", "gb18030"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", errors="ignore")


def http_json(url: str, headers: dict | None = None, timeout: int = 15, retries: int = 1):
    return json.loads(http_text(url, headers=headers, timeout=timeout, retries=retries).lstrip("\ufeff"))

def http_json_post(url: str, data: bytes = b"", headers: dict | None = None, timeout: int = 15, retries: int = 1):
    return json.loads(http_post(url, data=data, headers=headers, timeout=timeout, retries=retries).decode("utf-8", errors="ignore").lstrip("\ufeff"))


TAG_RE = re.compile(r"<[^>]+>")
SCRIPT_RE = re.compile(r"<(script|style)[^>]*>.*?</\1>", re.S | re.I)


def strip_html(value: str | None) -> str:
    if not value:
        return ""
    s = SCRIPT_RE.sub(" ", str(value))
    s = re.sub(r"<br\s*/?>|</p>|</div>|</li>", " ", s, flags=re.I)
    s = TAG_RE.sub(" ", s)
    # 来源接口偶尔返回被截断的 HTML 片段（例如 '<div class="vi'），一并清掉
    s = re.sub(r"<[^>]*$", " ", s)
    s = re.sub(r"<[^>]*>", " ", s)
    s = re.sub(r"\b(?:class|style|data-[\w-]+)\s*=\s*[\"'][^\"']*[\"']?", " ", s, flags=re.I)
    s = html.unescape(s)
    s = s.replace("\u3000", " ").replace("\xa0", " ").replace("\u200b", "")
    s = re.sub(r"\s+", " ", s)
    return s.strip()


def clean(value: str | None) -> str:
    if not value:
        return ""
    s = html.unescape(str(value)).replace("\u3000", " ").replace("\xa0", " ").replace("\u200b", "")
    return re.sub(r"\s+", " ", s).strip()


def trim(text: str, limit: int = 165) -> str:
    s = clean(text)
    if len(s) <= limit:
        return s
    cut = s[:limit]
    # 优先在标点处收尾
    for sep in ("。", "！", "？", "；", "，", " "):
        pos = cut.rfind(sep)
        if pos >= int(limit * 0.62):
            return cut[: pos + (0 if sep == " " else 1)].rstrip("，、；：") + "…"
    return cut.rstrip() + "…"


def parse_dt(value, default: datetime | None = None) -> datetime:
    """把各种时间格式解析为带时区的 datetime（默认东八区）。"""
    if value is None or value == "":
        return default or NOW
    if isinstance(value, (int, float)):
        ts = float(value)
        if ts > 1e12:
            ts /= 1000.0
        return datetime.fromtimestamp(ts, TZ)
    s = str(value).strip()
    if not s:
        return default or NOW
    # 纯数字时间戳
    if re.fullmatch(r"\d{10,13}", s):
        return parse_dt(int(s))
    # ISO 8601（带 Z 或时区）
    try:
        iso = s.replace("Z", "+00:00")
        if re.match(r"^\d{4}-\d{2}-\d{2}T", iso):
            d = datetime.fromisoformat(iso)
            if d.tzinfo is None:
                d = d.replace(tzinfo=TZ)
            return d.astimezone(TZ)
    except ValueError:
        pass
    # 2026-12-16 07:00:00 / 2026/12/16 07:00
    m = re.match(r"^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})日?(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?", s)
    if m:
        y, mo, d, hh, mm, ss = m.groups()
        return datetime(int(y), int(mo), int(d), int(hh or 0), int(mm or 0), int(ss or 0), tzinfo=TZ)
    # 12-17 / 12/17
    m = re.match(r"^(\d{1,2})[-/月](\d{1,2})日?(?:\s+(\d{1,2}):(\d{2}))?$", s)
    if m:
        mo, d, hh, mm = m.groups()
        dt = datetime(NOW.year, int(mo), int(d), int(hh or 0), int(mm or 0), tzinfo=TZ)
        if dt > NOW + timedelta(days=3):
            dt = dt.replace(year=NOW.year - 1)
        return dt
    # 相对时间
    m = re.search(r"(\d+)\s*秒前", s)
    if m:
        return NOW - timedelta(seconds=int(m.group(1)))
    m = re.search(r"(\d+)\s*分钟前", s)
    if m:
        return NOW - timedelta(minutes=int(m.group(1)))
    m = re.search(r"(\d+)\s*小时前", s)
    if m:
        return NOW - timedelta(hours=int(m.group(1)))
    m = re.search(r"(\d+)\s*天前", s)
    if m:
        return NOW - timedelta(days=int(m.group(1)))
    m = re.search(r"(\d+)\s*周前", s)
    if m:
        return NOW - timedelta(weeks=int(m.group(1)))
    base = None
    hm = re.search(r"(\d{1,2}):(\d{2})", s)
    if "前天" in s:
        base = NOW - timedelta(days=2)
    elif "昨天" in s:
        base = NOW - timedelta(days=1)
    elif "今天" in s or "刚刚" in s:
        base = NOW
    if base is not None:
        if hm:
            return base.replace(hour=int(hm.group(1)), minute=int(hm.group(2)), second=0, microsecond=0)
        return base
    # RFC 822
    try:
        d = parsedate_to_datetime(s)
        if d.tzinfo is None:
            d = d.replace(tzinfo=TZ)
        return d.astimezone(TZ)
    except Exception:  # noqa: BLE001
        pass
    return default or NOW


def iso(dt: datetime) -> str:
    return dt.astimezone(TZ).isoformat(timespec="seconds")


def classify(title: str, default: str = "资讯") -> str:
    t = title or ""
    if re.search(r"外挂|违规|封禁|处罚|处理公告|公平运营|打击", t):
        return "公告"
    if re.search(
        r"版本更新|更新说明|更新公告|维护公告|维护预告|版本内容|版本活动|版本前瞻|前瞻节目|版本PV|版本情报|版本资讯|版本开启|新版本|更新维护|更新指南|客户端更新|停服更新|闪断更新|停机维护|版本专题|版本上线|更新预告|版本PV|版本「|版本【|大版本|赛季更新|资料片",
        t,
    ):
        return "版本"
    if re.search(
        r"活动|祈愿|概率UP|概率提升|卡池|征集|签到|福利|联动|返场|复刻|限时|礼包|通行证|时装|皮肤|上新|特惠|开放|开启|嘉年华|音乐会|线下|快闪|直播|兑换|同人|创作|生日|周年|庆典|展览",
        t,
        re.I,
    ):
        return "活动"
    if re.search(r"角色|PV|演示|立绘|主题曲|单曲|MV|动画|短片|预告|情报|访谈|声优|CG|先导|人物|壁纸|EP|音乐|原声|手书", t, re.I):
        return "角色"
    if re.search(r"公告|通知|说明|修复|优化|调整|封禁|违规|处罚|公平|概率公示|问卷|测试|招募|预下载|停运|账号|安全|防沉迷|隐私|协议|名单|指引|规则|说明|答疑|提示", t):
        return "公告"
    return default


TAG_RULES = [
    ("版本更新", r"版本更新|更新说明|更新公告|新版本|版本开启|版本PV|版本前瞻|版本资讯|资料片"),
    ("新角色", r"新角色|角色PV|角色演示|共鸣者|干员|式神|UP|概率提升|祈愿|卡池|跃迁|调频"),
    ("活动福利", r"活动|福利|礼包|签到|征集|兑换|周年|庆典|联动|返场|复刻"),
    ("版本PV", r"PV|动画|短片|预告|主题曲|单曲|MV"),
    ("更新维护", r"维护|更新修复|闪退|优化|修复|停服|闪断|预下载"),
    ("官方公告", r"公告|通知|说明|处罚|封禁|概率公示|问卷|测试|招募|规则"),
    ("行业观察", r"行业|市场|收入|流水|榜单|产业|出海|融资|财报|分析|访谈|现象"),
]


def extract_tags(title: str, summary: str, fallback: str = "") -> list[str]:
    text = f"{title} {summary}"
    tags: list[str] = []
    for name, pattern in TAG_RULES:
        if re.search(pattern, text, re.I) and name not in tags:
            tags.append(name)
    if not tags and fallback:
        tags.append(fallback)
    return tags[:4]


def make_item(
    *,
    source_id: str,
    orig_id: str,
    title: str,
    url: str,
    summary: str = "",
    published=None,
    image: str = "",
    category: str | None = None,
    default_category: str = "资讯",
    extra_tags: list[str] | None = None,
    force_company: str | None = None,
    force_game: str | None = None,
) -> dict:
    src = SOURCE_MAP[source_id]
    title = clean(title)
    summary = trim(strip_html(summary), 170)
    if not summary:
        summary = title
    dt = parse_dt(published)
    cat = category or classify(title, default=default_category)
    tags = extract_tags(title, summary, cat)
    for t in extra_tags or []:
        if t and t not in tags:
            tags.append(t)
    image = (image or "").strip()
    if image.startswith("//"):
        image = "https:" + image
    if image.startswith("http://"):
        image = "https://" + image[7:]
    return {
        "id": f"{source_id}-{orig_id}",
        "title": title,
        "summary": summary,
        "url": url,
        "sourceId": source_id,
        "source": src["name"],
        "company": force_company or src["company"],
        "game": force_game or src["game"],
        "kind": src["kind"],
        "category": cat,
        "publishedAt": iso(dt),
        "publishedTs": int(dt.timestamp() * 1000),
        "image": image,
        "tags": tags[:5],
    }


def unescape_js(s: str) -> str:
    return (
        s.replace("\\u002F", "/")
        .replace("\\/", "/")
        .replace('\\"', '"')
        .replace("\\n", " ")
        .replace("\\t", " ")
        .replace("\\\\", "\\")
    )


# ---------------------------------------------------------------------------
# 官方来源
# ---------------------------------------------------------------------------
def fetch_genshin():
    url = (
        "https://hk4e-api.mihoyo.com/common/hk4e_cn/announcement/api/getAnnList"
        "?game=hk4e&game_biz=hk4e_cn&lang=zh-cn&bundle_id=hk4e_cn&platform=pc"
        "&region=cn_gf01&level=55&uid=100000000"
    )
    data = http_json(url, headers={"Referer": "https://ys.mihoyo.com/main/news"}, timeout=22)["data"]
    type_names = {t["id"]: t.get("mi18n_name") or t.get("name") for t in data.get("type_list", [])}
    items = []
    for group in data.get("list", []):
        tname = type_names.get(group.get("type_id"), "")
        for it in group.get("list", []):
            title = it.get("title", "")
            cat = classify(title, default="公告" if group.get("type_id") == 2 else "活动")
            summary = it.get("subtitle") or ""
            if len(summary) < 8:
                summary = f"{tname or '官方公告'}｜{title}"
            items.append(
                make_item(
                    source_id="genshin",
                    orig_id=str(it.get("ann_id")),
                    title=title,
                    summary=summary,
                    url=f"https://ys.mihoyo.com/main/news/detail/{it.get('ann_id')}",
                    image=it.get("banner") or "",
                    published=it.get("start_time"),
                    category=cat,
                    extra_tags=[tname] if tname else None,
                )
            )
    return items


def fetch_starrail():
    url = (
        "https://hkrpg-api.mihoyo.com/common/hkrpg_cn/announcement/api/getAnnList"
        "?game=hkrpg&game_biz=hkrpg_cn&lang=zh-cn&bundle_id=hkrpg_cn&platform=pc"
        "&region=prod_gf_cn&level=70&uid=100000000"
    )
    data = http_json(url, headers={"Referer": "https://sr.mihoyo.com/news"}, timeout=22)["data"]
    items = []

    def add(it, default_cat="公告", group_label=""):
        title = it.get("title", "")
        summary = it.get("subtitle") or f"{group_label or '官方资讯'}｜{title}"
        items.append(
            make_item(
                source_id="starrail",
                orig_id=str(it.get("ann_id")),
                title=title,
                summary=summary,
                url=f"https://sr.mihoyo.com/news/{it.get('ann_id')}",
                image=it.get("banner") or it.get("img") or "",
                published=it.get("start_time"),
                category=classify(title, default=default_cat),
                extra_tags=[group_label] if group_label else None,
            )
        )

    for group in data.get("list", []):
        label = group.get("type_label") or ""
        for it in group.get("list", []):
            add(it, default_cat="公告", group_label=label)
    for pic_group in data.get("pic_list", []):
        for sub in pic_group.get("type_list", []):
            sub_label = sub.get("type_label") or pic_group.get("type_label") or "资讯"
            for it in sub.get("list", []):
                if it.get("title"):
                    add(it, default_cat="资讯", group_label=sub_label)
    return items


def _fetch_content_v2(app_id: str, chan_id: int, referer: str, limit: int = 15, base: str = "https://api-takumi-static.mihoyo.com/content_v2_user"):
    url = (
        f"{base}/app/{app_id}/getContentList?"
        + urllib.parse.urlencode({"iChanId": chan_id, "iPageSize": limit, "iPage": 1, "sLangKey": "zh-cn"})
    )
    data = http_json(url, headers={"Referer": referer}, timeout=22)
    if data.get("retcode") != 0:
        raise RuntimeError(f"content api retcode={data.get('retcode')} {data.get('message')}")
    return data.get("data", {}).get("list", [])


def _content_image(item: dict) -> str:
    ext = item.get("sExt")
    if isinstance(ext, str):
        try:
            ext = json.loads(ext)
        except Exception:  # noqa: BLE001
            ext = {}
    if isinstance(ext, dict):
        for key in ("news-banner", "banner", "cover", "news-cover"):
            arr = ext.get(key)
            if isinstance(arr, list) and arr:
                first = arr[0]
                if isinstance(first, dict) and first.get("url"):
                    return first["url"]
        for value in ext.values():
            if isinstance(value, list) and value and isinstance(value[0], dict) and value[0].get("url"):
                if str(value[0].get("url")).lower().endswith((".png", ".jpg", ".jpeg", ".webp")):
                    return value[0]["url"]
    return ""


def fetch_zzz():
    chan_map = {278: "资讯", 279: "公告", 280: "活动"}
    items, seen = [], set()
    for chan, cat in chan_map.items():
        rows = _fetch_content_v2("706fd13a87294881", chan, "https://zzz.mihoyo.com/main/news", limit=14)
        for it in rows:
            iid = str(it.get("iInfoId"))
            if iid in seen:
                continue
            seen.add(iid)
            title = it.get("sTitle", "")
            summary = it.get("sIntro") or strip_html(it.get("sContent"))
            items.append(
                make_item(
                    source_id="zzz",
                    orig_id=iid,
                    title=title,
                    summary=summary,
                    url=f"https://zzz.mihoyo.com/main/news/detail/{iid}",
                    image=_content_image(it),
                    published=it.get("dtStartTime") or it.get("dtCreateTime"),
                    category=cat,
                )
            )
    return items


def fetch_bh3():
    rows = _fetch_content_v2(
        "b9d5f96cd69047eb", 693, "https://www.bh3.com/news", limit=24,
    )
    items = []
    for it in rows:
        iid = str(it.get("iInfoId"))
        title = it.get("sTitle", "")
        summary = it.get("sIntro") or strip_html(it.get("sContent"))
        items.append(
            make_item(
                source_id="bh3",
                orig_id=iid,
                title=title,
                summary=summary,
                url=f"https://www.bh3.com/news/{iid}",
                image=_content_image(it),
                published=it.get("dtStartTime") or it.get("dtCreateTime"),
            )
        )
    return items


def fetch_bh2():
    payload = http_json_post(
        "https://www.benghuai.com/news/getNotice",
        data=b"",
        headers={"Referer": "https://www.benghuai.com/news/"},
        timeout=18,
    )
    data = payload.get("data") or {}
    if not isinstance(data, dict):
        raise RuntimeError("崩坏学园2公告接口结构变化")
    sections = [
        ("new", "最新公告", "资讯"),
        ("version", "版本信息", "版本"),
        ("gach", "祈愿信息", "活动"),
        ("event", "活动介绍", "活动"),
    ]
    items, seen = [], set()
    for key, label, default_cat in sections:
        for it in (data.get(key) or [])[:14]:
            iid = str(it.get("id") or "")
            title = clean(it.get("title"))
            if not iid or not title or iid in seen:
                continue
            seen.add(iid)
            items.append(
                make_item(
                    source_id="bh2",
                    orig_id=iid,
                    title=title,
                    summary=f"《崩坏学园2》官方{label}｜{title}",
                    url=f"https://www.benghuai.com/news/?para=1_{iid}",
                    published=it.get("time"),
                    category=classify(title, default=default_cat),
                    extra_tags=[label],
                )
            )
    if not items:
        raise RuntimeError("崩坏学园2公告接口返回为空")
    return items


def fetch_planet():
    chan_map = {1264: ("公告", 10), 1265: ("资讯", 10), 1263: ("活动", 8)}
    items, seen = [], set()
    for chan, (cat, limit) in chan_map.items():
        rows = _fetch_content_v2(
            "26702175a73c4f67", chan, "https://planet.mihoyo.com/news", limit=limit
        )
        for it in rows:
            iid = str(it.get("iInfoId"))
            if iid in seen:
                continue
            seen.add(iid)
            title = clean(it.get("sTitle"))
            if not title:
                continue
            summary = it.get("sIntro") or strip_html(it.get("sContent")) or f"《星布谷地》官方{cat}｜{title}"
            items.append(
                make_item(
                    source_id="planet",
                    orig_id=iid,
                    title=title,
                    summary=summary,
                    url=f"https://planet.mihoyo.com/news/detail/{iid}",
                    image=_content_image(it),
                    published=it.get("dtStartTime") or it.get("dtCreateTime"),
                    category=classify(title, default=cat),
                )
            )
    if not items:
        raise RuntimeError("星布谷地内容接口返回为空")
    return items


def fetch_tot():
    text = http_text("https://wd.mihoyo.com/m/information", headers={"Referer": "https://wd.mihoyo.com/"}, timeout=22)
    start = text.find("window.__NUXT__")
    sub = text[start : start + 60000] if start >= 0 else text
    pairs = re.findall(r'contentId:"(\d+)",title:"(.*?)",intro:[^,]*,start_time:"([^"]+)"', sub)
    items, seen = [], set()
    for cid, title, start_time in pairs:
        if cid in seen:
            continue
        seen.add(cid)
        title = unescape_js(title)
        items.append(
            make_item(
                source_id="tot",
                orig_id=cid,
                title=title,
                summary=f"《未定事件簿》官方资讯｜{title}",
                url=f"https://wd.mihoyo.com/m/information/detail/{cid}",
                published=start_time,
                default_category="资讯",
            )
        )
    if not items:
        raise RuntimeError("未定事件簿页面结构变化，未解析到资讯")
    return items


def fetch_wuwa():
    base = "https://media-cdn-mingchao.kurogame.com/akiwebsite/website2.0/json/G152/zh"
    main = http_json(f"{base}/MainMenu.json", timeout=22)
    type_map = {t.get("contentId"): t.get("contentLabel") for t in main.get("articleType", [])}
    rows = http_json(f"{base}/ArticleMenu.json", timeout=22)
    items = []
    for it in rows:
        aid = it.get("articleId")
        title = it.get("articleTitle", "")
        tlabel = type_map.get(it.get("articleType"), "")
        cat = classify(title, default="活动" if "活动" in tlabel else ("公告" if "公告" in tlabel else "资讯"))
        summary = it.get("articleDesc") or strip_html(it.get("articleContent"))
        items.append(
            make_item(
                source_id="wuwa",
                orig_id=str(aid),
                title=title,
                summary=summary,
                url=f"https://mc.kurogames.com/main/news/detail/{aid}",
                image=it.get("suggestCover") or it.get("articleCover") or "",
                published=it.get("startTime") or it.get("createTime"),
                category=cat,
                extra_tags=[tlabel] if tlabel else None,
            )
        )
    return items


def fetch_pgr():
    base = "https://media-cdn-zspms.kurogame.com/pnswebsite/website2.0/json/G144"
    rows = http_json(f"{base}/ArticleMenu.json", timeout=25)
    allowed = {4: "资讯", 5: "公告", 43: "活动"}
    items, seen = [], set()
    for it in rows:
        if it.get("articleType") not in allowed:
            continue
        aid = it.get("articleId")
        if aid in seen:
            continue
        seen.add(aid)
        title = it.get("articleTitle", "")
        cat = classify(title, default=allowed[it.get("articleType")])
        summary = it.get("articleDesc") or strip_html(it.get("articleContent"))
        items.append(
            make_item(
                source_id="pgr",
                orig_id=str(aid),
                title=title,
                summary=summary,
                url=f"https://pns.kurogames.com/news/{aid}",
                image=it.get("articleCover") or it.get("suggestCover") or "",
                published=it.get("startTime") or it.get("createTime"),
                category=cat,
            )
        )
    return items


def fetch_arknights():
    text = http_text("https://ak.hypergryph.com/news", headers={"Referer": "https://ak.hypergryph.com/"}, timeout=25)
    # RSC 数据被转义在 self.__next_f.push 的 JS 字符串中
    decoded_chunks = []
    for m in re.finditer(r'self\.__next_f\.push\(\[1,(".*?")\]\)</script>', text, re.S):
        try:
            decoded_chunks.append(json.loads(m.group(1)))
        except Exception:  # noqa: BLE001
            decoded_chunks.append(unescape_js(m.group(1))[1:-1])
    blob = "\n".join(decoded_chunks) if decoded_chunks else unescape_js(text)
    pattern = re.compile(
        r'\{"cid":"(\d+)","tab":"(\d)","sticky":(?:true|false),"title":"(.*?)","author":"(.*?)",'
        r'"displayTime":(\d+),"cover":"(.*?)","extraCover":"(.*?)","brief":"(.*?)"\}',
        re.S,
    )
    tab_map = {"0": "公告", "1": "活动", "2": "资讯"}
    items, seen = [], set()
    for cid, tab, title, author, ts, cover, extra, brief in pattern.findall(blob):
        if cid in seen:
            continue
        seen.add(cid)
        title = unescape_js(title)
        items.append(
            make_item(
                source_id="arknights",
                orig_id=cid,
                title=title,
                summary=unescape_js(brief) or f"《明日方舟》官方{tab_map.get(tab, '资讯')}",
                url=f"https://ak.hypergryph.com/news/{cid}",
                image=cover or extra or "",
                published=int(ts),
                category=classify(title, default=tab_map.get(tab, "资讯")),
            )
        )
    if not items:
        # 回退：从 bannerData 中获取
        for cid, title, cover, ts in re.findall(
            r'\\"cid\\":\\"(\d+)\\",\\"tab\\":\\"0\\",\\"lang\\":\\"zh-cn\\",\\"title\\":\\"(.*?)\\",\\"desc\\":\\".*?\\",\\"pcCover\\":\\"(.*?)\\",.*?\\"ts\\":(\d+)',
            text,
        ):
            items.append(
                make_item(
                    source_id="arknights", orig_id=cid, title=unescape_js(title),
                    summary="《明日方舟》官方资讯", url=f"https://ak.hypergryph.com/news/{cid}",
                    image=unescape_js(cover), published=int(ts),
                )
            )
    if not items:
        raise RuntimeError("明日方舟页面结构变化，未解析到资讯")
    return items


def fetch_endfield():
    text = http_text(
        "https://endfield.hypergryph.com/news",
        headers={"Referer": "https://endfield.hypergryph.com/"},
        timeout=22,
    )
    decoded_chunks = []
    for m in re.finditer(r'self\.__next_f\.push\(\[1,(".*?")\]\)</script>', text, re.S):
        try:
            decoded_chunks.append(json.loads(m.group(1)))
        except Exception:  # noqa: BLE001
            decoded_chunks.append(unescape_js(m.group(1))[1:-1])
    blob = "\n".join(decoded_chunks) if decoded_chunks else unescape_js(text)
    pattern = re.compile(
        r'\{"cid":"(\d+)","tab":"([^"]+)","sticky":(?:true|false),"title":"(.*?)","author":"(.*?)",'
        r'"displayTime":(\d+),"cover":"(.*?)","extraCover":"(.*?)","brief":"(.*?)"\}',
        re.S,
    )
    tab_map = {"notices": "公告", "news": "资讯"}
    items, seen = [], set()
    for cid, tab, title, author, ts, cover, extra, brief in pattern.findall(blob):
        if cid in seen:
            continue
        seen.add(cid)
        title = unescape_js(title)
        if not title:
            continue
        default_cat = tab_map.get(tab, "资讯")
        items.append(
            make_item(
                source_id="endfield",
                orig_id=cid,
                title=title,
                summary=unescape_js(brief) or f"《明日方舟：终末地》官方{default_cat}｜{title}",
                url=f"https://endfield.hypergryph.com/news/{cid}",
                image=cover or extra or "",
                published=int(ts),
                category=classify(title, default=default_cat),
            )
        )
    if not items:
        raise RuntimeError("终末地页面结构变化，未解析到资讯")
    return items


def fetch_re1999():
    text = http_text("https://re1999.movergames.com/news.html", timeout=22)
    pattern = re.compile(
        r'<a class="news-item" href="([^"]+)" title="(.*?)">\s*'
        r'<span class="news-type">\s*(.*?)\s*</span>\s*'
        r'<span class="news-title[^"]*"\s*>.*?</span\s*>\s*'
        r'<span class="news-time">\s*(.*?)\s*</span>',
        re.S,
    )
    items, seen = [], set()
    for href, title, typ, date_s in pattern.findall(text):
        title = clean(html.unescape(title))
        url = urllib.parse.urljoin("https://re1999.movergames.com/news.html", href)
        if url in seen or not title:
            continue
        seen.add(url)
        typ = clean(strip_html(typ))
        typ = "活动" if typ in ("活動", "活动") else ("公告" if typ == "公告" else "资讯")
        items.append(
            make_item(
                source_id="re1999",
                orig_id=re.sub(r"\W+", "-", href)[-40:],
                title=title,
                summary=f"《重返未来：1999》官方{typ}（繁体中文站）",
                url=url,
                published=strip_html(date_s),
                category=classify(title, default=typ),
            )
        )
    if not items:
        raise RuntimeError("重返未来：1999 页面结构变化，未解析到资讯")
    return items[:35]


def fetch_onmyoji():
    text = http_text("https://yys.163.com/news/", timeout=22)
    pattern = re.compile(
        r'<a class="link" href="([^"]+)"[^>]*title="(.*?)">\s*'
        r'<p class="p-tit">(.*?)</p>\s*<p class="p-mess">(.*?)</p>\s*<span class="category[^"]*">(.*?)</span>',
        re.S,
    )
    items, seen = [], set()
    for href, title, ptit, mess, typ in pattern.findall(text):
        url = "https:" + href if href.startswith("//") else urllib.parse.urljoin("https://yys.163.com/news/", href)
        if url in seen:
            continue
        seen.add(url)
        title = clean(html.unescape(title))
        # p-tit 形如 "12-17 标题"
        m = re.match(r"^(\d{1,2}-\d{1,2})\s*(.*)$", clean(strip_html(ptit)))
        date_s = m.group(1) if m else ""
        title = clean(title) or (m.group(2) if m else "")
        items.append(
            make_item(
                source_id="onmyoji",
                orig_id=re.sub(r"[^0-9A-Za-z]+", "-", url.split("/")[-1]),
                title=title,
                summary=strip_html(mess),
                url=url,
                published=parse_dt(date_s) if date_s else None,
                category=classify(title, default="公告" if "公告" in typ else "资讯"),
                image="",
            )
        )
    if not items:
        raise RuntimeError("阴阳师官网结构变化，未解析到资讯")
    return items[:28]


def fetch_tof():
    text = http_text("https://ht.wanmei.com/news/", timeout=22)
    pattern = re.compile(
        r'<div class="listli">\s*<a href="([^"]+)"[^>]*>.*?'
        r'<span class="t">(.*?)</span><span class="n">\[?(.*?)\]?</span><span class="a">(.*?)</span>.*?'
        r'<div class="desc">(.*?)</div>',
        re.S,
    )
    items = []
    for href, date_s, typ, title, desc in pattern.findall(text):
        url = urllib.parse.urljoin("https://ht.wanmei.com/news/", href)
        title = clean(strip_html(title))
        if not title:
            continue
        items.append(
            make_item(
                source_id="tof",
                orig_id=re.sub(r"\W+", "-", href)[-36:],
                title=title,
                summary=strip_html(desc),
                url=url,
                published=strip_html(date_s),
                category=classify(title, default="公告" if "公告" in typ else "资讯"),
            )
        )
    if not items:
        raise RuntimeError("幻塔官网结构变化，未解析到资讯")
    return items[:24]


def fetch_yh():
    pattern = re.compile(
        r'<a href="(/news/[^"]+)"><div class="listItem"><div><h2 class="title">(.*?)</h2>'
        r'<div class="des">(.*?)</div></div><div><p class="date">(.*?)</p><p class="type">(.*?)</p>',
        re.S,
    )
    items, seen = [], set()
    for page in ("", "index1.html", "index2.html"):
        url = "https://yh.wanmei.com/news/" + page
        try:
            text = http_text(url, headers={"Referer": "https://yh.wanmei.com/news/"}, timeout=18)
        except Exception:  # noqa: BLE001
            if items:
                break
            raise
        for href, title, desc, date_s, typ in pattern.findall(text):
            full_url = urllib.parse.urljoin("https://yh.wanmei.com/news/", href)
            if full_url in seen:
                continue
            seen.add(full_url)
            title = clean(strip_html(title))
            if not title:
                continue
            typ = clean(strip_html(typ))
            default_cat = "公告" if "公告" in typ else ("活动" if "活动" in typ else "资讯")
            items.append(
                make_item(
                    source_id="yh",
                    orig_id=re.sub(r"[^0-9A-Za-z]+", "-", href.rsplit("/", 1)[-1]) or str(abs(hash(full_url))),
                    title=title,
                    summary=strip_html(desc) or f"《异环》官方{typ or '资讯'}｜{title}",
                    url=full_url,
                    published=strip_html(date_s),
                    category=classify(title, default=default_cat),
                    extra_tags=[typ] if typ else None,
                )
            )
    if not items:
        raise RuntimeError("异环官网结构变化，未解析到资讯")
    return items[:40]


# ---------------------------------------------------------------------------
# 行业媒体（RSS / Atom，按二次元相关关键词筛选）
# ---------------------------------------------------------------------------
def _parse_rss(text: str):
    root = ET.fromstring(text.encode("utf-8", errors="ignore"))
    entries = []
    if root.tag.lower().endswith("feed"):
        ns = {"a": "http://www.w3.org/2005/Atom"}
        for e in root.findall("a:entry", ns):
            link_el = e.find("a:link", ns)
            link = link_el.get("href") if link_el is not None else ""
            entries.append(
                {
                    "title": e.findtext("a:title", default="", namespaces=ns),
                    "link": link,
                    "date": e.findtext("a:published", default="", namespaces=ns) or e.findtext("a:updated", default="", namespaces=ns),
                    "desc": e.findtext("a:summary", default="", namespaces=ns) or e.findtext("a:content", default="", namespaces=ns),
                    "image": "",
                }
            )
        return entries
    # RSS 1.0 / RDF（4Gamer 等）
    rss1 = "{http://purl.org/rss/1.0/}"
    rss1_items = root.findall(f".//{rss1}item")
    if rss1_items:
        entries = []
        for it in rss1_items:
            desc = it.findtext(f"{rss1}description") or ""
            entries.append(
                {
                    "title": it.findtext(f"{rss1}title") or "",
                    "link": it.findtext(f"{rss1}link") or "",
                    "date": it.findtext(f"{rss1}date") or "",
                    "desc": desc,
                    "image": "",
                }
            )
        return entries
    for it in root.findall(".//item"):
        desc = it.findtext("description") or ""
        content = it.findtext("{http://purl.org/rss/1.0/modules/content/}encoded") or ""
        image = ""
        enc = it.find("enclosure")
        if enc is not None and (enc.get("type") or "").startswith("image"):
            image = enc.get("url") or ""
        if not image:
            m = re.search(r'<img[^>]+src=["\']([^"\']+)', content or desc, re.I)
            if m:
                image = m.group(1)
        entries.append(
            {
                "title": it.findtext("title") or "",
                "link": it.findtext("link") or "",
                "date": it.findtext("pubDate") or "",
                "desc": content or desc,
                "image": image,
            }
        )
    return entries


def _fetch_media(source_id: str, feed_url: str, limit: int = 18):
    text = http_text(feed_url, timeout=22)
    entries = _parse_rss(text)
    items = []
    for e in entries:
        title = strip_html(e["title"])
        desc = strip_html(e["desc"])
        if not title:
            continue
        if not ACG_KEYWORDS.search(f"{title} {desc}"):
            continue
        try:
            dt = parse_dt(e["date"])
        except Exception:  # noqa: BLE001
            dt = NOW
        items.append(
            make_item(
                source_id=source_id,
                orig_id=re.sub(r"\W+", "-", e["link"]).strip("-")[-36:] or str(abs(hash(title))),
                title=title,
                summary=trim(desc, 170),
                url=e["link"],
                image=e.get("image") or "",
                published=dt,
                category=classify(title, default="媒体"),
                force_game="行业",
                force_company="行业媒体",
            )
        )
    return items[:limit]


def fetch_yystv():
    return _fetch_media("yystv", "https://www.yystv.cn/rss/feed")


def fetch_youxichaguan():
    return _fetch_media("youxichaguan", "https://www.youxichaguan.com/feed", limit=10)


def fetch_gcores():
    return _fetch_media("gcores", "https://www.gcores.com/rss")


def fetch_gamelook():
    return _fetch_media("gamelook", "http://www.gamelook.com.cn/feed", limit=14)


def fetch_gematsu():
    return _fetch_media("gematsu", "https://www.gematsu.com/feed", limit=12)


def fetch_automaton():
    return _fetch_media("automaton", "https://automaton-media.com/en/feed/", limit=12)


def fetch_4gamer():
    return _fetch_media("4gamer", "https://www.4gamer.net/rss/index.xml", limit=12)


FETCHERS = {
    "genshin": fetch_genshin,
    "starrail": fetch_starrail,
    "zzz": fetch_zzz,
    "bh3": fetch_bh3,
    "bh2": fetch_bh2,
    "tot": fetch_tot,
    "planet": fetch_planet,
    "wuwa": fetch_wuwa,
    "pgr": fetch_pgr,
    "arknights": fetch_arknights,
    "endfield": fetch_endfield,
    "re1999": fetch_re1999,
    "onmyoji": fetch_onmyoji,
    "yh": fetch_yh,
    "yystv": fetch_yystv,
    "youxichaguan": fetch_youxichaguan,
    "gcores": fetch_gcores,
    "gamelook": fetch_gamelook,
    "gematsu": fetch_gematsu,
    "automaton": fetch_automaton,
    "4gamer": fetch_4gamer,
}


# ---------------------------------------------------------------------------
# 聚合、去重、打分、输出
# ---------------------------------------------------------------------------
def norm_title(title: str) -> str:
    return re.sub(r"[^\w\u4e00-\u9fff]", "", clean(title).lower())


def score_item(it: dict) -> float:
    """用于重要程度排序和头条选择（仅基于来源类型、分类和新近程度，不改写内容）。"""
    score = 0.0
    cat_bonus = {"版本": 34, "活动": 24, "角色": 22, "公告": 16, "资讯": 12, "媒体": 8}
    score += cat_bonus.get(it.get("category"), 8)
    if it.get("kind") == "official":
        score += 26
    if it.get("image"):
        score += 8
    if re.search(r"版本更新|版本PV|前瞻|周年|联动|新角色|上线|公测|测试|定档", it.get("title", "")):
        score += 12
    age_h = max(0.0, (NOW.timestamp() * 1000 - it.get("publishedTs", 0)) / 3600000)
    if age_h <= 6:
        score += 26
    elif age_h <= 24:
        score += 20
    elif age_h <= 72:
        score += 12
    elif age_h <= 168:
        score += 5
    elif age_h > 24 * 30:
        score -= 10
    return round(score, 2)


def main():
    global NOW
    debug_ids = None
    if "--debug" in sys.argv:
        idx = sys.argv.index("--debug")
        debug_ids = set(sys.argv[idx + 1].split(",")) if idx + 1 < len(sys.argv) else None

    prev_items, prev_sources = [], {}
    if DATA_FILE.exists() and not debug_ids:
        try:
            prev = json.loads(DATA_FILE.read_text(encoding="utf-8"))
            prev_items = prev.get("items", [])
            prev_sources = {s["id"]: s for s in prev.get("sources", [])}
        except Exception:  # noqa: BLE001
            prev_items, prev_sources = [], {}

    results: dict[str, list] = {}
    statuses: dict[str, dict] = {}

    def run_one(sid: str):
        t0 = time.time()
        try:
            rows = FETCHERS[sid]()
            return sid, rows, None, int((time.time() - t0) * 1000)
        except Exception as exc:  # noqa: BLE001
            return sid, [], f"{type(exc).__name__}: {exc}", int((time.time() - t0) * 1000)

    if debug_ids is not None:
        selected = [s["id"] for s in SOURCES if s["id"] in debug_ids]
        for sid in selected:
            _, rows, err, ms = run_one(sid)
            print(f"\n=== {sid} | {len(rows)} items | {ms}ms | err={err}")
            for r in sorted(rows, key=lambda x: -x["publishedTs"])[:5]:
                print(" -", r["publishedAt"][:16], f"[{r['category']}]", r["title"][:58], "|", r["url"][:70])
        return

    # 所有来源并发抓取，并设置 22 秒总硬超时：慢源不拖累整轮巡检
    q: queue.Queue = queue.Queue()

    def worker(sid: str):
        q.put(run_one(sid))

    for s in SOURCES:
        threading.Thread(target=worker, args=(s["id"],), daemon=True).start()

    done = 0
    deadline = time.time() + 22
    while done < len(SOURCES) and time.time() < deadline:
        remaining = max(0.05, min(0.5, deadline - time.time()))
        try:
            sid, rows, err, ms = q.get(timeout=remaining)
        except queue.Empty:
            continue
        done += 1
        results[sid] = rows
        statuses[sid] = {"error": err, "ms": ms, "fetched": len(rows)}
    for s in SOURCES:
        if s["id"] not in statuses:
            statuses[s["id"]] = {
                "error": "TimeoutError: 单次抓取超过 22 秒，本轮跳过",
                "ms": 22000,
                "fetched": 0,
            }

    # 按来源组装（抓取失败时沿用 7 天内缓存，保证页面不空白）
    all_items = []
    raw_rows_by_source: dict[str, list] = {}
    for s in SOURCES:
        sid = s["id"]
        rows = results.get(sid, [])
        if not rows:
            cutoff = NOW.timestamp() * 1000 - 7 * 86400 * 1000
            rows = [x for x in prev_items if x.get("sourceId") == sid and x.get("publishedTs", 0) >= cutoff]
        rows.sort(key=lambda x: -x.get("publishedTs", 0))
        raw_rows_by_source[sid] = rows
        all_items.extend(rows)

    # 去重：同一游戏 + 归一化标题只保留一条；官方优先，其次信息更完整/更新
    kind_rank = {"official": 0, "media": 1}
    buckets: dict[tuple, list] = {}
    for it in all_items:
        key = (it.get("game", ""), norm_title(it.get("title", ""))[:46])
        buckets.setdefault(key, []).append(it)
    deduped = []
    for rows in buckets.values():
        rows.sort(
            key=lambda x: (
                kind_rank.get(x.get("kind"), 9),
                -len(x.get("summary", "")),
                -x.get("publishedTs", 0),
            )
        )
        deduped.append(rows[0])

    # 时间窗口：保留 75 天内；若不足 80 条则放宽，保证首屏有内容
    cutoff_ms = NOW.timestamp() * 1000 - KEEP_DAYS * 86400 * 1000
    fresh = [x for x in deduped if x.get("publishedTs", 0) >= cutoff_ms]
    if len(fresh) < 120:
        fresh = deduped
    fresh.sort(key=lambda x: -x.get("publishedTs", 0))
    # 限制总量：优先保证每个来源都有露出，再按时间补齐
    if len(fresh) > MAX_ITEMS:
        keep_ids, per_source = set(), {}
        for x in fresh:
            sid = x["sourceId"]
            if per_source.get(sid, 0) < 24:
                keep_ids.add(x["id"])
                per_source[sid] = per_source.get(sid, 0) + 1
        for x in fresh:
            if len(keep_ids) >= MAX_ITEMS:
                break
            keep_ids.add(x["id"])
        fresh = [x for x in fresh if x["id"] in keep_ids][:MAX_ITEMS]

    for it in fresh:
        it["score"] = score_item(it)
        it["tags"] = (it.get("tags") or [])[:5]

    # 来源状态：数量与最新时间均以最终展示集合为准
    final_sources = []
    for s in SOURCES:
        sid = s["id"]
        st = statuses.get(sid, {"error": "no result", "ms": 0, "fetched": 0})
        rows = raw_rows_by_source.get(sid, [])
        shown = [x for x in fresh if x.get("sourceId") == sid]
        used_cache = (not results.get(sid)) and bool(rows)
        latest = max((x.get("publishedTs", 0) for x in shown), default=0)
        final_sources.append(
            {
                "id": sid,
                "name": s["name"],
                "company": s["company"],
                "game": s["game"],
                "kind": s["kind"],
                "home": s["home"],
                "color": s["color"],
                "count": len(shown),
                "fetchedCount": st["fetched"],
                "ok": st["error"] is None or used_cache,
                "stale": st["error"] is not None and used_cache,
                "usedCache": used_cache,
                "tookMs": st["ms"],
                "latestAt": iso(parse_dt(latest / 1000)) if latest else "",
                "error": None if st["error"] is None else str(st["error"])[:140],
            }
        )

    # 头条：优先近 7 天且含图的官方版本/活动/角色资讯
    recent_cut = NOW.timestamp() * 1000 - 7 * 86400 * 1000
    headline_pool = [x for x in fresh if x.get("kind") == "official" and x["publishedTs"] >= recent_cut]
    if len(headline_pool) < 3:
        headline_pool = [x for x in fresh if x.get("kind") == "official"][:12]
    headline_ids = [
        x["id"] for x in sorted(headline_pool, key=lambda x: (-x["score"], -x["publishedTs"]))[:3]
    ]
    for it in fresh:
        it["headline"] = it["id"] in headline_ids

    # 统计
    games = sorted({x["game"] for x in fresh if x.get("game") and x["game"] != "行业"})
    companies = []
    company_order = ["米哈游", "库洛游戏", "鹰角网络", "深蓝互动", "网易", "完美世界", "行业媒体"]
    company_order += sorted({x.get("company", "") for x in fresh} - set(company_order))
    for c in company_order:
        n = sum(1 for x in fresh if x.get("company") == c)
        if n:
            companies.append({"name": c, "count": n})
    # 所有来源抓取完成后再取时间，确保页面显示的「数据生成时间」不是任务开始时间
    NOW = datetime.now(TZ)
    last_24h = NOW.timestamp() * 1000 - 86400 * 1000
    payload = {
        "meta": {
            "name": "次元雷达",
            "tagline": "ACG NEWS RADAR",
            "generatedAt": iso(NOW),
            "generatedTs": int(NOW.timestamp() * 1000),
            "updateIntervalMinutes": 5,
            "fetchTimeoutNote": "GitHub Actions 每 5 分钟调度一次；页面每 60 秒检查新数据",
            "total": len(fresh),
            "todayCount": sum(1 for x in fresh if x["publishedTs"] >= last_24h),
            "officialCount": sum(1 for x in fresh if x.get("kind") == "official"),
            "mediaCount": sum(1 for x in fresh if x.get("kind") == "media"),
            "headlineIds": headline_ids,
            "games": games,
            "companies": companies,
            "sources": final_sources,
            "notice": "本站为纯资讯聚合器：自动抓取各游戏官网、官方公告接口与行业媒体公开内容，仅做归类、去重与链接回原文，不调用生成式 AI，不改写原文，不代表官方立场。",
        },
        "items": fresh,
    }
    DATA_FILE.parent.mkdir(parents=True, exist_ok=True)
    DATA_FILE.write_text(json.dumps(payload, ensure_ascii=False, indent=1), encoding="utf-8")

    ok = sum(1 for s in final_sources if s["ok"] and not s["stale"])
    print(f"[{iso(NOW)}] sources ok={ok}/{len(final_sources)}, items={len(fresh)}")
    for s in final_sources:
        flag = "OK " if s["ok"] and not s["stale"] else ("CACHE" if s["usedCache"] else "FAIL")
        print(f"  {flag:5} {s['id']:10} {s['count']:3} items  {s['tookMs']:5}ms  {s['error'] or ''}")


if __name__ == "__main__":
    main()