#!/usr/bin/env python3
"""Build the ticket-board mock fixtures from the public JNG Jira snapshot.

  python3 build-jng-fixture.py [~/projects/jira-ticket-blob]

Reads `issues/*.json` (raw REST v3, see the blob README) and writes, next to this script:
  jng-cards.json    board cards (specs/ticket-board-api "Card fields") for every open ticket,
                    done tickets of the last 14 days, plus recent older done / won't-fix ones;
  jng-details.json  `tix show` results (requested show@1 shape) for a subset of tickets.
Mapping follows judo-ng import-jira-tickets (status/type map, rank from board order,
referenced_modules from BlackBeltTechnology repo links). A stand-in for the dry-run import
(design D13). See change: add-ticket-boardui.
"""
import datetime as dt
import glob
import json
import os
import re
import sys

BLOB = os.path.expanduser(sys.argv[1] if len(sys.argv) > 1 else "~/projects/jira-ticket-blob")
OUT = os.path.dirname(os.path.abspath(__file__))
NOW = dt.date(2026, 12, 3)  # snapshot day = the mocks' "today"

STATUS = {"To Do": "todo", "In Progress": "in-progress", "Ready For Test": "in-review", "Blocked": "blocked",
          "Done": "done", "Wont fix": "cancelled", "To Be Revised": "todo"}
TYPE = {"Task": "task", "Story": "story", "Bug": "bug", "Epic": "epic", "Sub-task": "sub-task", "Idea": "idea", "Pull Request": "task"}
REPO_RE = re.compile(r"github\.com/BlackBeltTechnology/([A-Za-z0-9._-]+)")


def slug(s):
    return re.sub(r"[^a-z0-9]+", "_", s.lower()).strip("_")


def adf_text(node, out, depth=0):
    """ADF -> compact markdown (paragraphs, lists, code, links; enough for the detail panel)."""
    if node is None:
        return
    t = node.get("type")
    kids = node.get("content", [])
    if t == "text":
        txt = node.get("text", "")
        for m in node.get("marks", []):
            if m["type"] == "code":
                txt = f"`{txt}`"
            elif m["type"] == "strong":
                txt = f"**{txt}**"
            elif m["type"] == "link":
                txt = f"[{txt}]({m['attrs'].get('href', '')})"
        out.append(txt)
    elif t in ("mention",):
        out.append("@" + node.get("attrs", {}).get("text", "").lstrip("@"))
    elif t == "hardBreak":
        out.append("\n")
    elif t == "inlineCard":
        out.append(node.get("attrs", {}).get("url", ""))
    elif t == "codeBlock":
        out.append("\n```\n")
        for k in kids:
            adf_text(k, out, depth)
        out.append("\n```\n")
    elif t in ("bulletList", "orderedList"):
        for i, k in enumerate(kids):
            out.append("\n" + "  " * depth + ("- " if t == "bulletList" else f"{i + 1}. "))
            for kk in k.get("content", []):
                adf_text(kk, out, depth + 1)
        out.append("\n")
    elif t == "heading":
        out.append("\n\n**")
        for k in kids:
            adf_text(k, out, depth)
        out.append("**\n\n")
    elif t == "paragraph":
        for k in kids:
            adf_text(k, out, depth)
        out.append("\n\n" if depth == 0 else "")
    elif t == "media":
        out.append(f"[{node.get('attrs', {}).get('alt', 'attachment')}](attachments/{node.get('attrs', {}).get('id', '')})")
    else:
        for k in kids:
            adf_text(k, out, depth)


def md(adf):
    if not adf:
        return ""
    out = []
    adf_text(adf, out)
    return re.sub(r"\n{3,}", "\n\n", "".join(out)).strip()


def day(s):
    return s[:10] if s else ""


def modules_of(raw):
    return sorted({m for m in REPO_RE.findall(raw) if m.startswith("judo")})


issues = {}
for path in glob.glob(os.path.join(BLOB, "issues", "*.json")):
    with open(path) as fh:
        d = json.load(fh)
    issues[d["key"]] = d

cards, details = [], {}
open_rank = []
for key, d in issues.items():
    f = d["fields"]
    jstatus = f["status"]["name"]
    status = STATUS.get(jstatus)
    if status is None:
        continue
    labels = list(f.get("labels") or [])
    if jstatus == "To Be Revised":
        labels.append("to-be-revised")
    if f["issuetype"]["name"] == "Pull Request":
        labels.append("legacy-pr")
    links = f.get("issuelinks") or []
    rels = {}
    for ln in links:
        if "outwardIssue" in ln:
            rels.setdefault(slug(ln["type"]["outward"]), []).append(ln["outwardIssue"]["key"])
        else:
            rels.setdefault(slug(ln["type"]["inward"]), []).append(ln["inwardIssue"]["key"])
    children = [s["key"] for s in (f.get("subtasks") or [])]
    if children:
        rels["child"] = children
    raw = json.dumps(f.get("description")) + json.dumps(f.get("comment"))
    comments = (f.get("comment") or {}).get("comments", [])
    card = {
        "key": key,
        "title": f["summary"],
        "status": status,
        "type": TYPE[f["issuetype"]["name"]],
        "priority": (f.get("priority") or {}).get("name", "Moderate").lower(),
        "assignee": (f.get("assignee") or {}).get("displayName", ""),
        "rank": None,
        "created": day(f["created"]),
        "resolved": day(f.get("resolutiondate")) if status in ("done", "cancelled") else "",
        "components": [c["name"] for c in (f.get("components") or [])],
        "labels": sorted(set(labels)),
        "referenced_modules": modules_of(raw),
        "parent": (f.get("parent") or {}).get("key", ""),
        "relationCount": sum(len(v) for v in rels.values()),
        "commentCount": (f.get("comment") or {}).get("total", len(comments)),
    }
    cards.append(card)
    if status not in ("done", "cancelled"):
        open_rank.append((f.get("customfield_10011") or "~", card))
    events = [{"ts": f["created"][:19] + "Z", "kind": "create", "by": (f.get("reporter") or {}).get("displayName", ""), "to": "todo"}]
    for h in sorted((d.get("changelog") or {}).get("histories", []), key=lambda h: h["created"]):
        for it in h.get("items", []):
            who = (h.get("author") or {}).get("displayName", "")
            ts = h["created"][:19] + "Z"
            if it["field"] == "status" and STATUS.get(it.get("fromString")) and STATUS.get(it.get("toString")):
                events.append({"ts": ts, "kind": "move", "by": who, "from": STATUS[it["fromString"]], "to": STATUS[it["toString"]]})
            elif it["field"] == "assignee" and it.get("toString"):
                events.append({"ts": ts, "kind": "assign", "by": who, "to": it["toString"]})
    details[key] = {
        "key": key,
        "description": md(f.get("description")),
        "events": events,
        "relations": rels,
        "changes": [],
        "prs": sorted({u for u in re.findall(r"https://github\.com/BlackBeltTechnology/[A-Za-z0-9._-]+/pull/\d+", raw)}),
        "commits": [],
        "comments": [
            {"id": f"c-{c['id']}", "author": (c.get("author") or {}).get("displayName", ""), "at": c["created"][:16].replace("T", " "), "themes": [], "body": md(c.get("body"))}
            for c in comments[-8:]
        ],
        "attachments": [
            {"id": a["id"], "name": a["filename"], "location": f"attachments/{a['id']}-{a['filename']}", "type": a.get("mimeType", ""), "size": a.get("size", 0)}
            for a in (f.get("attachment") or [])
        ],
    }

for i, (_, c) in enumerate(sorted(open_rank, key=lambda x: x[0])):
    c["rank"] = 1000 * (i + 1)

cutoff = (NOW - dt.timedelta(days=14)).isoformat()
done = sorted((c for c in cards if c["status"] == "done"), key=lambda c: c["resolved"], reverse=True)
wont = sorted((c for c in cards if c["status"] == "cancelled"), key=lambda c: c["resolved"], reverse=True)
keep = [c for c in cards if c["status"] not in ("done", "cancelled")]
keep += [c for c in done if c["resolved"] >= cutoff] + [c for c in done if c["resolved"] < cutoff][:150] + wont[:80]
keys = {c["key"] for c in keep}
in_flight = [c["key"] for c in keep if c["status"] in ("in-progress", "in-review", "blocked")]
chatty = [c["key"] for c in sorted(keep, key=lambda c: -c["commentCount"])[:60]]
want = set(in_flight) | set(chatty) | {c["key"] for c in keep if c["status"] == "done" and c["resolved"] >= cutoff}
with open(os.path.join(OUT, "jng-cards.json"), "w") as fh:
    json.dump(sorted(keep, key=lambda c: int(c["key"].split("-")[1])), fh, ensure_ascii=False, separators=(",", ":"))
with open(os.path.join(OUT, "jng-details.json"), "w") as fh:
    json.dump({k: v for k, v in details.items() if k in want and k in keys}, fh, ensure_ascii=False, separators=(",", ":"))
print(f"cards {len(keep)} (open {sum(1 for c in keep if c['status'] not in ('done','cancelled'))}), details {len(want & keys)}")
