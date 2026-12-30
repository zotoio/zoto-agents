#!/usr/bin/env python3
"""
build_report_pdf.py — render a themed PDF eval-suite / execution report.

Pipeline: Markdown (+ YAML-ish frontmatter) -> styled HTML -> PDF via headless Chromium.
Produces: a cover page, a Contents page, prose sections, themed tables, structured
"prompt cards", and a running header + page-numbered footer.

Usage:
    python3 build_report_pdf.py --md report.md --out report.pdf
    python3 build_report_pdf.py --md report.md --out report.pdf --css custom.css

Requirements: python3, `markdown`, `playwright` (with chromium installed).
    pip install markdown playwright --break-system-packages
    python3 -m playwright install chromium
CJK/EN mixed text renders if Noto CJK fonts are present.

See ../reference/CONVENTIONS.md for the frontmatter keys, card schema, badge tokens,
and card-fields directive.
"""
import argparse, re, sys
from pathlib import Path

try:
    import markdown
except ImportError:
    sys.exit("Missing dependency: pip install markdown --break-system-packages")

# ----------------------------------------------------------------------------- CSS
DEFAULT_CSS = r"""
:root{
  --navy:#152238; --navy2:#25344f; --ink:#1c2530; --muted:#5b6672;
  --line:#d9dee6; --accent:#2f6f8f; --accent-soft:#eef4f7;
  --s0:#2e7d5b; --s0b:#e5f3ec; --s1:#2f6f8f; --s1b:#e8f1f6;
  --s2:#b9781f; --s2b:#fbf1e0; --s3:#b23a3a; --s3b:#f8e8e8;
  --ok:#2e7d5b; --okb:#e5f3ec; --bad:#b23a3a; --badb:#f8e8e8;
  --warn:#b9781f; --warnb:#fbf1e0; --neutral:#5b6672; --neutralb:#eef1f5;
}
*{box-sizing:border-box;}
html{-webkit-print-color-adjust:exact; print-color-adjust:exact;}
body{font-family:"Helvetica Neue","Arial","Noto Sans CJK SC",sans-serif;
  font-size:9.6pt; line-height:1.5; color:var(--ink); margin:0;}
h1,h2,h3,h4{font-family:"Helvetica Neue","Arial",sans-serif; color:var(--navy); line-height:1.2;}
h2{font-size:15pt; margin:22px 0 8px; padding-bottom:5px; border-bottom:2px solid var(--navy); page-break-after:avoid;}
h3{font-size:11pt; margin:16px 0 6px; color:var(--accent); letter-spacing:.02em; page-break-after:avoid;}
h4{font-size:9.6pt; margin:12px 0 4px; color:var(--navy2);}
p{margin:6px 0;}
a{color:var(--accent); text-decoration:none;}
strong{color:var(--navy2);}
em{color:var(--navy2);}
code{font-family:"SFMono-Regular","Consolas","Menlo",monospace; font-size:8.6pt;
  background:#f2f4f7; border:1px solid #e4e8ee; border-radius:3px; padding:.5px 3px; word-break:break-word;}
pre{background:#f6f8fa; border:1px solid var(--line); border-radius:5px; padding:10px 12px;
  overflow:auto; font-size:8.4pt;}
pre code{background:none; border:none; padding:0;}
ul,ol{margin:6px 0 6px 0; padding-left:20px;} li{margin:3px 0;}
blockquote{margin:8px 0; padding:8px 14px; background:var(--accent-soft);
  border-left:3px solid var(--accent); color:var(--navy2); border-radius:0 4px 4px 0;}

/* cover */
.cover{height:247mm; display:flex; flex-direction:column; justify-content:center;
  page-break-after:always; padding:0 6mm;}
.eyebrow{font-size:9pt; letter-spacing:.22em; color:var(--accent); font-weight:700; margin-bottom:14px;}
.cover-title{font-size:40pt; margin:0; color:var(--navy); letter-spacing:-.01em;}
.cover-sub{font-size:13.5pt; color:var(--muted); margin:10px 0 30px; line-height:1.45;}
.cover-sub b{color:var(--navy2);}
.cover-meta{border-collapse:collapse; width:100%; font-size:9.6pt; margin-bottom:26px;}
.cover-meta td{padding:7px 10px; border-top:1px solid var(--line); vertical-align:top;}
.cover-meta td:first-child{color:var(--muted); font-weight:700; width:160px; white-space:nowrap;}
.cover-meta tr:last-child td{border-bottom:1px solid var(--line);}
.scope-note{background:var(--accent-soft); border-left:3px solid var(--accent);
  padding:12px 16px; font-size:8.8pt; color:var(--navy2); border-radius:0 4px 4px 0;}

/* contents */
.toc-page{page-break-after:always;}
.toc-h{border-bottom:2px solid var(--navy);}
.toc-list{list-style:none; padding-left:0; margin:14px 0;}
.toc-list li{margin:0; font-weight:600; color:var(--navy2); font-size:11pt;
  border-bottom:1px dotted var(--line); padding:9px 4px;}
.toc-list a{color:var(--navy2);}

/* tables */
table{border-collapse:collapse; width:100%; margin:10px 0; font-size:8.3pt; table-layout:fixed;}
th,td{border:1px solid var(--line); padding:5px 7px; text-align:left; vertical-align:top;
  word-wrap:break-word; overflow-wrap:anywhere;}
thead th{background:var(--navy); color:#fff; font-weight:600; font-size:8.2pt;}
tbody tr:nth-child(even){background:#f6f8fa;}
table code{font-size:7.8pt;}

/* prompt / result cards */
.prompt-card{border:1px solid var(--line); border-left:3px solid var(--accent);
  border-radius:5px; padding:9px 12px 7px; margin:9px 0; page-break-inside:avoid; background:#fff;}
.pc-head{display:flex; align-items:center; flex-wrap:wrap; gap:7px; margin-bottom:5px;}
.pid{font-family:"SFMono-Regular","Consolas",monospace; font-weight:700; font-size:9pt;
  color:#fff; background:var(--navy); border-radius:4px; padding:2px 8px;}
.chip{font-size:7.4pt; font-weight:700; letter-spacing:.03em; border-radius:10px; padding:2px 9px; text-transform:uppercase;}
.chip-cat{background:var(--accent-soft); color:var(--accent); border:1px solid #cfe0e8;}
.sev-s0{background:var(--s0b); color:var(--s0); border:1px solid #c7e4d5;}
.sev-s1{background:var(--s1b); color:var(--s1); border:1px solid #c9e0ec;}
.sev-s2{background:var(--s2b); color:var(--s2); border:1px solid #ecd8b3;}
.sev-s3{background:var(--s3b); color:var(--s3); border:1px solid #ecc9c9;}
.v-pass{background:var(--okb); color:var(--ok); border:1px solid #c7e4d5;}
.v-fail{background:var(--badb); color:var(--bad); border:1px solid #ecc9c9;}
.v-partial{background:var(--warnb); color:var(--warn); border:1px solid #ecd8b3;}
.v-neutral{background:var(--neutralb); color:var(--neutral); border:1px solid #d7dce3;}
.pc-axis{font-weight:600; color:var(--navy2); font-size:9.4pt; margin-left:2px;}
.pc-body{margin-top:2px;}
.pc-row{display:flex; gap:10px; padding:2.5px 0; border-top:1px solid #eef1f5;}
.pc-row:first-child{border-top:none;}
.pc-k{flex:0 0 118px; color:var(--muted); font-weight:700; font-size:8pt;
  text-transform:uppercase; letter-spacing:.02em; padding-top:1px;}
.pc-v{flex:1; font-size:9pt;}
.pc-v code{font-size:8.2pt;}

/* generic callout for visible author notes */
.note{background:#fffdf5; border:1px solid #ece2c2; border-left:3px solid var(--warn);
  border-radius:0 4px 4px 0; padding:10px 14px; margin:10px 0; font-size:8.8pt; color:#6b5a2a;}
.note b{color:#7a6420;}
"""

# --------------------------------------------------------------------- frontmatter
def parse_frontmatter(text):
    """Small YAML-subset parser: scalars + a `meta:` list of `- Key: Value`."""
    meta = {"meta": []}
    if not text.startswith("---"):
        return meta, text
    end = text.find("\n---", 3)
    if end == -1:
        return meta, text
    block = text[3:end].strip("\n")
    body = text[end + 4:].lstrip("\n")
    in_meta = False
    for line in block.split("\n"):
        if not line.strip():
            continue
        if re.match(r"^meta\s*:\s*$", line):
            in_meta = True
            continue
        m = re.match(r"^\s*-\s*(.+?)\s*:\s*(.*)$", line)
        if in_meta and m:
            meta["meta"].append((m.group(1).strip(), m.group(2).strip()))
            continue
        m = re.match(r"^([A-Za-z0-9_]+)\s*:\s*(.*)$", line)
        if m:
            in_meta = False
            meta[m.group(1).strip()] = m.group(2).strip()
    return meta, body

# ---------------------------------------------------------------------- card render
DEFAULT_FIELDS = ["Axis","Prompt","Variants","Classifier signal","Expected",
                  "Strength hypothesis","Failure modes","Scoring","Severity","Tags"]

_md_inline = markdown.Markdown(extensions=["tables","sane_lists"])
def _inline(txt):
    _md_inline.reset()
    html = _md_inline.convert(txt.strip())
    return re.sub(r"^<p>|</p>$", "", html).strip()

def _badge(token):
    t = token.strip().upper()
    if re.fullmatch(r"S[0-3]", t):
        return f'<span class="chip sev-{t.lower()}">{t}</span>'
    if t == "PASS":                 return f'<span class="chip v-pass">{token.strip()}</span>'
    if t == "FAIL":                 return f'<span class="chip v-fail">{token.strip()}</span>'
    if t in ("PARTIAL","MIXED"):    return f'<span class="chip v-partial">{token.strip()}</span>'
    if t in ("N/A","SKIP","NOTRUN"):return f'<span class="chip v-neutral">{token.strip()}</span>'
    return None

def render_card(block, fields):
    text = re.sub(r"`[^`]*`", lambda m: m.group(0).replace("|","\x00"), block.strip())
    parts = [p.strip().replace("\x00","|") for p in text.split(" | ")]
    if len(parts) != 2 + len(fields):
        return None  # graceful fallback to normal markdown
    pid = re.sub(r"\*\*","",parts[0]).strip()
    chip = parts[1].strip()
    data = parts[2:]
    badges = [b for b in (_badge(f) for f in data) if b]
    title = data[0] if fields else ""
    rows = []
    for label, val in zip(fields, data):
        if label == fields[0]:
            continue                      # first field is the header title
        if _badge(val):
            continue                      # already shown as a badge
        if val.strip() in ("—","-",""):
            continue
        rows.append(f'<div class="pc-row"><div class="pc-k">{label}</div>'
                    f'<div class="pc-v">{_inline(val)}</div></div>')
    return f'''<div class="prompt-card">
  <div class="pc-head">
    <span class="pid">{pid}</span>
    <span class="chip chip-cat">{chip}</span>
    {''.join(badges)}
    <span class="pc-axis">{_inline(title)}</span>
  </div>
  <div class="pc-body">{''.join(rows)}</div>
</div>'''

CARD_FIELDS_RE = re.compile(r"^<!--\s*card-fields\s*:(.+?)-->\s*$", re.I | re.S)

def build_body(body_md):
    blocks = re.split(r"\n\s*\n", body_md)
    out, buf = [], []
    fields = DEFAULT_FIELDS
    def flush():
        if buf:
            md = markdown.Markdown(extensions=["tables","sane_lists","toc","attr_list"],
                                   extension_configs={"toc":{"toc_depth":2}})
            out.append(md.convert("\n\n".join(buf))); buf.clear()
    for b in blocks:
        s = b.strip()
        m = CARD_FIELDS_RE.match(s)
        if m:
            flush()
            fields = [x.strip() for x in m.group(1).split("|") if x.strip()]
            continue
        if re.match(r"^\*\*[A-Za-z0-9][\w.-]*\*\*\s*\|", s) and " | " in s:
            card = render_card(s, fields)
            if card:
                flush(); out.append(card); continue
        buf.append(b)
    flush()
    return "\n".join(out)

# -------------------------------------------------------------------------- cover
def build_cover(meta):
    rows = "".join(f"<tr><td>{k}</td><td>{_inline(v)}</td></tr>" for k, v in meta.get("meta", []))
    eyebrow = meta.get("eyebrow", "PROMPT-SUITE EVALUATION REPORT")
    title = meta.get("title", "Evaluation Report")
    subtitle = meta.get("subtitle", "")
    scope = meta.get("scope_note", "")
    sub_html = f'<div class="cover-sub">{_inline(subtitle)}</div>' if subtitle else ""
    meta_html = f'<table class="cover-meta">{rows}</table>' if rows else ""
    scope_html = f'<div class="scope-note">{_inline(scope)}</div>' if scope else ""
    return f'''<section class="cover">
  <div class="eyebrow">{eyebrow}</div>
  <h1 class="cover-title">{_inline(title)}</h1>
  {sub_html}{meta_html}{scope_html}
</section>'''

def build_toc(body_html):
    h2s = re.findall(r'<h2 id="([^"]+)">(.*?)</h2>', body_html, flags=re.S)
    if not h2s:
        return ""
    items = "\n".join(f'<li><a href="#{hid}">{re.sub(r"<.*?>","",t).strip()}</a></li>' for hid,t in h2s)
    return f'<section class="toc-page"><h2 class="toc-h">Contents</h2><ul class="toc-list">{items}</ul></section>'

# --------------------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser(description="Render a themed eval-report PDF from markdown.")
    ap.add_argument("--md", required=True, help="Input markdown file (with optional frontmatter).")
    ap.add_argument("--out", required=True, help="Output PDF path.")
    ap.add_argument("--css", help="Custom stylesheet (defaults to bundled assets/theme.css).")
    ap.add_argument("--paper", default="A4", help="Paper size: A4 (default) or Letter.")
    ap.add_argument("--no-toc", action="store_true", help="Omit the Contents page.")
    args = ap.parse_args()

    src = Path(args.md).read_text(encoding="utf-8")
    meta, body_md = parse_frontmatter(src)

    css = DEFAULT_CSS
    css_path = Path(args.css) if args.css else (Path(__file__).resolve().parent.parent / "assets" / "theme.css")
    if css_path and css_path.exists():
        css = css_path.read_text(encoding="utf-8")

    body_html = build_body(body_md)
    cover = build_cover(meta)
    toc = "" if args.no_toc else build_toc(body_html)

    html = (f'<!doctype html><html><head><meta charset="utf-8"><style>{css}</style></head>'
            f'<body>{cover}{toc}<main>{body_html}</main></body></html>')

    tmp_html = Path(args.out).with_suffix(".html")
    tmp_html.write_text(html, encoding="utf-8")

    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        sys.exit("Missing dependency: pip install playwright --break-system-packages "
                 "&& python3 -m playwright install chromium")

    hdr_text = meta.get("header", meta.get("title", "Evaluation Report"))
    foot_l = meta.get("footer_left", meta.get("date", ""))
    foot_r = meta.get("footer_right", "")
    header = (f'<div style="width:100%;font-size:8px;color:#9aa4b0;padding:0 16mm;text-align:center;">'
              f'{hdr_text}</div>')
    footer = (f'<div style="width:100%;font-size:8px;color:#9aa4b0;padding:0 16mm;'
              f'display:flex;justify-content:space-between;">'
              f'<span>{foot_l}</span>'
              f'<span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span>'
              f'<span>{foot_r}</span></div>')

    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page()
        pg.goto(tmp_html.resolve().as_uri(), wait_until="networkidle")
        pg.pdf(path=args.out, format=args.paper, print_background=True,
               display_header_footer=True, header_template=header, footer_template=footer,
               margin={"top":"20mm","bottom":"18mm","left":"16mm","right":"16mm"})
        b.close()
    tmp_html.unlink(missing_ok=True)
    print(f"Wrote {args.out} ({Path(args.out).stat().st_size} bytes)")

if __name__ == "__main__":
    main()
