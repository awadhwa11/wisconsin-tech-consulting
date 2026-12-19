#!/usr/bin/env python3
"""Website check for the fund site. Python 3.8+, no packages to install.

    python scripts/site_check.py https://yourfund.com
    python scripts/site_check.py https://yourfund.com --max-pages 100 --out report.csv

Crawls pages on the same site and reports:
  - broken links (internal and external) and broken images
  - pages with no title or no meta description
  - images with no alt text
  - copyright years in the footer that are out of date
  - links that still use http:// instead of https://
It only reads pages. It never submits forms or changes anything.
"""
import argparse
import csv
import datetime
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from html.parser import HTMLParser

UA = "Mozilla/5.0 (compatible; fund-site-check/1.0)"
SKIP = ("mailto:", "tel:", "javascript:", "#", "data:", "sms:")
# Sites that block automated checks; a 403/999 from these is not a broken link.
BOT_BLOCKERS = ("linkedin.com", "twitter.com", "x.com", "facebook.com", "instagram.com")


class Page(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.links, self.images, self.title, self.desc = [], [], "", None
        self._in_title = False
        self.text = []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "a" and a.get("href"):
            self.links.append(a["href"].strip())
        elif tag == "img":
            self.images.append((a.get("src") or "", a.get("alt")))
        elif tag == "title":
            self._in_title = True
        elif tag == "meta" and (a.get("name") or "").lower() == "description":
            self.desc = (a.get("content") or "").strip()

    def handle_endtag(self, tag):
        if tag == "title":
            self._in_title = False

    def handle_data(self, data):
        if self._in_title:
            self.title += data
        self.text.append(data)


def fetch(url, method="GET", timeout=15):
    """Returns (status, final_url, body_text). status 0 means no response."""
    req = urllib.request.Request(url, method=method, headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            body = ""
            if method == "GET" and "html" in (r.headers.get("Content-Type") or ""):
                body = r.read(2_000_000).decode(r.headers.get_content_charset() or "utf-8", "replace")
            return r.status, r.geturl(), body
    except urllib.error.HTTPError as e:
        return e.code, url, ""
    except Exception as e:  # DNS failure, timeout, TLS error
        return 0, url, str(e)


def check_link(url, cache):
    if url not in cache:
        status, _, err = fetch(url, "HEAD")
        if status in (0, 403, 405, 501):  # some servers refuse HEAD
            status, _, err = fetch(url, "GET")
        cache[url] = (status, err if status == 0 else "")
        time.sleep(0.1)
    return cache[url]


def main():
    ap = argparse.ArgumentParser(description="Check a website for broken links and missing page details.")
    ap.add_argument("url", help="Home page, for example https://yourfund.com")
    ap.add_argument("--max-pages", type=int, default=60, help="Stop after this many pages (default 60)")
    ap.add_argument("--out", default="site-report.csv", help="Where to write the report (default site-report.csv)")
    ap.add_argument("--skip-external", action="store_true", help="Only check links within the site")
    args = ap.parse_args()

    start = args.url if "://" in args.url else "https://" + args.url
    if not urllib.parse.urlparse(start).path:
        start += "/"
    host = urllib.parse.urlparse(start).netloc.lower().replace("www.", "")
    same_site = lambda u: urllib.parse.urlparse(u).netloc.lower().replace("www.", "") == host
    year = datetime.date.today().year
    queue, seen, issues, cache = [start], {start}, [], {}
    pages = 0

    def add(page, kind, detail):
        issues.append({"page": page, "issue": kind, "detail": detail})

    while queue and pages < args.max_pages:
        url = queue.pop(0)
        status, final, body = fetch(url)
        pages += 1
        print(f"[{pages}] {status} {url}", file=sys.stderr)
        if status != 200:
            add(url, "Page did not load", f"status {status or 'no response'} {body if status == 0 else ''}".strip())
            continue
        p = Page()
        try:
            p.feed(body)
        except Exception as e:
            add(url, "Page could not be read", str(e))
            continue
        if not p.title.strip():
            add(url, "No page title", "")
        if not p.desc:
            add(url, "No meta description", "Search engines and link previews use this")
        for src, alt in p.images:
            if alt is None:
                add(url, "Image has no alt text", src[:200])
        text = " ".join(p.text)
        for m in re.finditer(r"(?:©|&copy;|copyright)\s*(?:\d{4}\s*[-–]\s*)?(\d{4})", text, re.I):
            if int(m.group(1)) < year:
                add(url, "Copyright year is out of date", f"shows {m.group(1)}, current year is {year}")
        targets = [(h, "link") for h in p.links] + [(s, "image") for s, _ in p.images if s]
        for href, what in targets:
            if not href or href.lower().startswith(SKIP):
                continue
            full = urllib.parse.urldefrag(urllib.parse.urljoin(final, href))[0]
            full = re.sub(r"/index\.html?$", "/", full)
            if not full.startswith(("http://", "https://")):
                continue
            internal = same_site(full)
            if full.startswith("http://") and start.startswith("https://"):
                add(url, "Link uses http instead of https", full)
            if internal and what == "link" and full not in seen and not re.search(r"\.(pdf|jpe?g|png|gif|svg|zip|docx?|xlsx?|pptx?|mp4|ics)$", full, re.I):
                seen.add(full)
                queue.append(full)
            if not internal and args.skip_external:
                continue
            st, err = check_link(full, cache)
            if any(b in full for b in BOT_BLOCKERS) and st in (0, 403, 429, 999):
                continue
            if st == 0 or st >= 400:
                add(url, f"Broken {what}", f"{full} (status {st or 'no response'}{': ' + err if err else ''})")

    with open(args.out, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=["page", "issue", "detail"])
        w.writeheader()
        w.writerows(issues)
    counts = {}
    for i in issues:
        k = i["issue"]
        counts[k] = counts.get(k, 0) + 1
    print(f"\nChecked {pages} pages and {len(cache)} links on {host}.")
    if queue:
        print(f"Stopped at --max-pages {args.max_pages}; {len(queue)} more pages were not checked.")
    if not issues:
        print("No problems found.")
    for k, v in sorted(counts.items(), key=lambda kv: -kv[1]):
        print(f"  {v:4d}  {k}")
    print(f"Full list: {args.out}")
    return 1 if any(i["issue"].startswith(("Broken", "Page did not")) for i in issues) else 0


if __name__ == "__main__":
    sys.exit(main())
