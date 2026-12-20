"""Local-only Playwright test. Requires Python playwright and Chromium.
Start tests/local-services.mjs and frontend/test-local/vite.config.ts as documented.
"""
import os, re, uuid
from urllib.parse import urlparse,parse_qs
from playwright.sync_api import sync_playwright, expect
run=uuid.uuid4().hex[:8]
base="http://127.0.0.1:5173/"
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"),headless=True,args=["--no-sandbox"])
    errors=[]
    def page(suffix,mobile=False):
        ctx=browser.new_context(viewport={"width":390,"height":844} if mobile else {"width":1280,"height":900})
        ctx.add_init_script(f"sessionStorage.setItem('test-user','{run+suffix}')")
        ctx.route("https://fonts.googleapis.com/**",lambda r:r.abort())
        tab=ctx.new_page()
        tab.on("pageerror",lambda e: errors.append(str(e)))
        tab.on("dialog",lambda d:d.accept())
        tab.goto(base,wait_until="domcontentloaded")
        expect(tab.get_by_text("My Secret Santa groups")).to_be_visible(timeout=20000)
        return tab
    def form(tab,heading):
        return tab.locator("form").filter(has=tab.get_by_role("heading",name=heading,exact=True))
    def create(tab,name,display):
        f=form(tab,"Create a group")
        f.get_by_label("Group name").fill(name)
        f.get_by_label("Your display name").fill(display)
        f.get_by_role("button",name="Create Secret Santa group").click()
        expect(tab.get_by_text("Group invitation created!")).to_be_visible()
        url=tab.locator(".invite-notice code").inner_text()
        return url
    def join(tab,url,display,secret,manual=False):
        args=parse_qs(urlparse(url).fragment)
        if not manual:
            tab.goto(url,wait_until="domcontentloaded")
        f=form(tab,"Join a group")
        f.get_by_label("Group ID").fill(args["groupId"][0]); f.get_by_label("Invitation token").fill(args["invite"][0])
        f.get_by_label("Your display name").fill(display)
        f.get_by_label("Wishlist items",exact=False).fill(secret)
        f.get_by_label("Interests",exact=False).fill("Reading")
        f.get_by_role("button",name="Join group",exact=True).click()
        expect(tab.get_by_label("Choose a group")).to_have_value(args["groupId"][0],timeout=12000)
        expect(f.get_by_label("Invitation token")).to_have_value("")
    owner=page("a")
    invite=create(owner,"Browser exchange","Alice")
    owner_id=parse_qs(urlparse(invite).fragment)["groupId"][0]
    bob=page("b")
    create(bob,"Previous group","Bob")
    join(bob,invite,"Bob","secret-book",True) # regression: manual join chooses new group
    charlie=page("c"); join(charlie,invite,"Charlie","secret-mug")
    diana=page("d",True); join(diana,invite,"Diana","secret-plant")
    eve=page("e"); join(eve,invite,"Eve","secret-game")
    owner.get_by_role("button",name="Refresh",exact=True).click()
    expect(owner.get_by_text("5 members",exact=True)).to_be_visible(timeout=15000)
    roster=owner.locator(".participants-panel")
    expect(roster.get_by_text("Eve",exact=True)).to_be_visible()
    assert "secret-" not in roster.inner_text()
    w=form(owner,"Your private wishlist")
    expect(w.get_by_label("Gift ideas",exact=False)).to_be_enabled()
    w.get_by_label("Gift ideas",exact=False).fill("secret-alice")
    w.get_by_role("button",name="Save wishlist").click()
    expect(w.get_by_text("Wishlist updated.")).to_be_visible()
    constraints=form(owner,"Pair restrictions")
    constraints.get_by_label("Participant A").select_option(label="Alice")
    constraints.get_by_label("Participant B").select_option(label="Bob")
    constraints.get_by_role("button",name="Add blocked pair").click()
    constraints.get_by_role("button",name="Save all restrictions").click()
    expect(constraints.get_by_text("Pair restrictions saved.")).to_be_visible()
    owner.get_by_role("button",name="Generate Secret Santa draw").click()
    expect(owner.get_by_text("Draw version 1.",exact=False)).to_be_visible(timeout=12000)
    tabs=[owner,bob,charlie,diana,eve]
    names=["Alice","Bob","Charlie","Diana","Eve"]
    before={}
    for tab,name in zip(tabs,names):
        tab.get_by_role("button",name="Refresh",exact=True).click()
        reveal=tab.locator(".reveal-panel")
        reveal.get_by_role("button",name="Reveal my recipient").click()
        recipient=reveal.locator(".recipient-card h2")
        expect(recipient).to_be_visible()
        before[name]=recipient.inner_text()
        assert before[name]!=name
        assert "secret-" in reveal.inner_text()
        expect(form(tab,"Your private wishlist").get_by_role("button",name="Wishlist locked")).to_be_disabled()
    assert len(set(before.values()))==5 and before["Alice"]!="Bob" and before["Bob"]!="Alice"
    assert not bob.get_by_role("heading",name="Smart dropout recovery").count()
    owner.get_by_label("Participant leaving").select_option(label="Charlie")
    owner.get_by_role("button",name="Remove and recover draw").click()
    expect(owner.get_by_text("Recovered:",exact=False)).to_be_visible(timeout=12000)
    expect(owner.get_by_text("4 members",exact=True)).to_be_visible()
    for tab in [owner,bob,diana,eve]:
        tab.get_by_role("button",name="Refresh",exact=True).click()
        expect(tab.get_by_text("Draw version 2.",exact=False)).to_be_visible()
        expect(tab.locator(".recipient-card")).to_have_count(0)
        tab.get_by_role("button",name="Reveal my recipient").click()
        expect(tab.locator(".recipient-card h2")).to_be_visible()
        assert tab.locator(".recipient-card h2").inner_text()!="Charlie"
    charlie.get_by_role("button",name="Refresh",exact=True).click()
    expect(charlie.get_by_role("heading",name="No groups yet")).to_be_visible()
    expect(charlie.locator(".recipient-card")).to_have_count(0)
    assert diana.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 2"),"mobile horizontal overflow"
    assert not errors,errors
    print("PASS: five browser users, manual and invitation joins, privacy, wishlist editing, pair restrictions, draw, private reveals, recovery/version refresh, dropped access, and mobile layout")
    browser.close()
