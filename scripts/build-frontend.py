#!/usr/bin/env python3
"""Render Flask/Jinja templates to static HTML for Cloudflare Pages.

Usage: python3 scripts/build-frontend.py [source_dir]
Requires jinja2 (source project's .venv has it; or pip install jinja2).
Pages that need server-side data (export_print) are skipped: export is a
501 placeholder in this round.
"""
import os
import shutil
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "..", "english-studio")
SRC = os.path.abspath(SRC)
PUBLIC = os.path.join(ROOT, "public")

# template -> (output file, active nav key)
PAGES = {
    "dashboard.html": ("index.html", "dashboard"),
    "words.html": ("words.html", "words"),
    "favorites.html": ("favorites.html", "favorites"),
    "review.html": ("review.html", "review"),
    "test.html": ("test.html", "test"),
    "wrong.html": ("wrong.html", "wrong"),
    "phonetics.html": ("phonetics.html", "phonetics"),
    "grammar.html": ("grammar.html", "grammar"),
    "grammar_quiz.html": ("grammar-quiz.html", "grammar"),
    "rules.html": ("rules.html", "rules"),
    "stats.html": ("stats.html", "stats"),
    "ai.html": ("ai.html", "ai"),
    "settings.html": ("settings.html", "settings"),
    "daily.html": ("daily.html", "daily"),
    "placement.html": ("placement.html", "placement"),
    "confusions.html": ("confusions.html", "confusions"),
    "export.html": ("export.html", "export"),
    "me.html": ("me.html", "me"),
    "404.html": ("404.html", ""),
}


def main():
    try:
        from jinja2 import Environment, FileSystemLoader
    except ImportError:
        sys.exit("jinja2 not found; run with the source project's venv python "
                 "or: pip install jinja2")

    env = Environment(loader=FileSystemLoader(os.path.join(SRC, "templates")),
                      autoescape=True)
    env.globals["url_for"] = lambda endpoint, filename=None: "/static/" + (filename or "")

    os.makedirs(PUBLIC, exist_ok=True)
    for tpl, (out, active) in PAGES.items():
        html = env.get_template(tpl).render(active=active)
        with open(os.path.join(PUBLIC, out), "w", encoding="utf-8") as f:
            f.write(html)
        print("rendered", tpl, "->", out)

    # login page: standalone template, strip Jinja conditionals/vars
    login = env.get_template("login.html").render(error="", next="/")
    login = login.replace('action="/login"', 'action="/api/login"')
    # next + error come from the query string on the static page
    login = login.replace("</body>", """<script>
(function(){var q=new URLSearchParams(location.search);
var n=q.get('next');if(n&&n[0]==='/'&&n[1]!=='/')document.querySelector('input[name=next]').value=n;
var e=q.get('error');if(e){var d=document.createElement('div');d.className='error';d.setAttribute('role','alert');
d.textContent=e;var f=document.querySelector('form');f.insertBefore(d,f.children[2]);}})();
</script></body>""")
    with open(os.path.join(PUBLIC, "login.html"), "w", encoding="utf-8") as f:
        f.write(login)
    print("rendered login.html")

    # static assets
    dst = os.path.join(PUBLIC, "static")
    if os.path.exists(dst):
        shutil.rmtree(dst)
    shutil.copytree(os.path.join(SRC, "static"), dst)
    print("copied static assets")
    # session expired -> bounce to login (Flask version redirected server-side)
    app_js = os.path.join(dst, "js", "app.js")
    with open(app_js, encoding="utf-8") as f:
        code = f.read()
    needle = "    if (!res.ok) {"
    inject = ("    if (res.status === 401 && location.pathname !== '/login') {\n"
              "      location.href = '/login?next=' + encodeURIComponent(location.pathname);\n"
              "    }\n")
    if needle in code and "status === 401" not in code:
        code = code.replace(needle, inject + needle, 1)
        with open(app_js, "w", encoding="utf-8") as f:
            f.write(code)
        print("patched app.js 401 redirect")

    # Pages serves /words from words.html automatically (clean URLs);
    # only the nested grammar quiz route needs a rewrite.
    lines = ["/grammar/quiz /grammar-quiz 200"]
    with open(os.path.join(PUBLIC, "_redirects"), "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    print("wrote _redirects", len(lines), "rules")


if __name__ == "__main__":
    main()
