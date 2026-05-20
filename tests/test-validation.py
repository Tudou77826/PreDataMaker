from playwright.sync_api import sync_playwright
import time, sys
sys.stdout.reconfigure(encoding='utf-8')

PASSED = 0
FAILED = 0

def log(label, ok, detail=""):
    global PASSED, FAILED
    if ok:
        print(f"  PASS {label}")
        PASSED += 1
    else:
        print(f"  FAIL {label}" + (f" — {detail}" if detail else ""))
        FAILED += 1

def wait_for_status(page, keywords, timeout=300):
    for i in range(timeout):
        time.sleep(1)
        status = page.text_content("#status-bar")
        for kw in keywords:
            if kw in status:
                return status
    return status

def test():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        page.on("pageerror", lambda err: print(f"  [JS ERROR] {err}"))

        page.goto("http://localhost:3000", wait_until="networkidle")
        time.sleep(2)

        # === Test 1: API connectivity ===
        print("\n--- Test 1: API 连通性 ---")
        health = page.evaluate("fetch('/api/health').then(r=>r.json())")
        log("API 可达", health.get("status") == "ok")

        models = page.evaluate("fetch('/api/models').then(r=>r.json())")
        log("模型列表", len(models.get("models", [])) >= 2,
            f"count={len(models.get('models', []))}")

        # === Test 2: Parse ER model ===
        print("\n--- Test 2: 解析 ER 模型 ---")
        yaml = page.evaluate("fetch('/api/samples/ecommerce').then(r=>r.text())")
        page.evaluate("""(yaml) => {
            const ta = document.getElementById('yaml-input');
            ta.value = yaml;
            ta.dispatchEvent(new Event('input', { bubbles: true }));
        }""", yaml)
        yaml_len = page.evaluate("document.getElementById('yaml-input').value.length")
        log("YAML 已填入", yaml_len > 100, f"len={yaml_len}")

        page.click("#btn-parse")
        time.sleep(5)

        status = page.text_content("#status-bar")
        log("解析成功", "成功" in status or "表" in status, status)

        er_count = page.evaluate("document.querySelectorAll('#er-diagram-container svg *').length")
        log("ER 图已渲染", er_count > 5, f"svg元素={er_count}")

        step2_ok = page.evaluate('!document.querySelector(".sb-step[data-step=preview]").disabled')
        log("步骤2 已启用", step2_ok)

        # === Test 3: Generate SQL (pre-filled data from YAML partial_data) ===
        print("\n--- Test 3: 生成 SQL（预填数据） ---")
        page.evaluate('document.getElementById("btn-generate").disabled = false')
        page.click("#btn-generate")
        print("  点击生成...")

        status = wait_for_status(page, ["完成", "失败"])
        log("生成完成", "完成" in status, status)

        time.sleep(2)
        sql = page.text_content("#sql-output") or ""
        log("SQL 含 INSERT", "INSERT" in sql)
        log("SQL 含用户数据", "zhangsan" in sql or "admin" in sql)

        # === Test 4: Enum validation ===
        print("\n--- Test 4: 枚举值校验 ---")
        # Switch to preview step and CSV tab
        page.evaluate('document.querySelector(".sb-step[data-step=preview]").disabled = false')
        page.click('.sb-step[data-step="preview"]')
        time.sleep(0.5)
        page.click('button[data-sub="csv"]')
        time.sleep(0.5)

        # Fill orders with invalid status
        page.evaluate("""() => {
            const ord = document.querySelector('textarea[data-table="orders"]');
            if (ord) { ord.value = 'status\\nINVALID_STATUS'; ord.dispatchEvent(new Event('input', { bubbles: true })); }
        }""")
        print("  orders: 填入 INVALID_STATUS")

        # Clear previous error list
        page.evaluate("""() => {
            const el = document.querySelector('.error-list');
            if (el) el.remove();
        }""")

        page.evaluate('document.getElementById("btn-generate").disabled = false')
        page.click("#btn-generate")
        time.sleep(1)

        error_text = page.evaluate("""() => {
            const el = document.querySelector('.error-list');
            return el ? el.textContent : '';
        }""")
        status = page.text_content("#status-bar")
        print(f"  状态: {status}")

        has_enum_err = "不在" in error_text or "INVALID" in error_text.upper() or "校验失败" in status
        log("枚举值校验", has_enum_err, error_text[:150] if error_text else status)

        # === Test 5: Relationship reference validation ===
        print("\n--- Test 5: 关系引用校验 ---")
        # Clear previous errors
        page.evaluate("""() => {
            const el = document.querySelector('.error-list');
            if (el) el.remove();
        }""")
        # Provide users with id column and orders with user_id referencing it
        page.evaluate("""() => {
            const usr = document.querySelector('textarea[data-table="users"]');
            if (usr) { usr.value = 'id,username\\n1,alice\\n2,bob'; usr.dispatchEvent(new Event('input', { bubbles: true })); }
            const ord = document.querySelector('textarea[data-table="orders"]');
            if (ord) { ord.value = 'user_id,status\\n99999,pending'; ord.dispatchEvent(new Event('input', { bubbles: true })); }
        }""")
        print("  users: id=1,2 | orders: user_id=99999")

        page.evaluate('document.getElementById("btn-generate").disabled = false')
        page.click("#btn-generate")
        time.sleep(1)

        error_text = page.evaluate("""() => {
            const el = document.querySelector('.error-list');
            return el ? el.textContent : '';
        }""")
        status = page.text_content("#status-bar")
        print(f"  状态: {status}")

        has_ref_err = "99999" in error_text or "找不到" in error_text or "校验失败" in status
        log("关系引用校验", has_ref_err, error_text[:150] if error_text else status)

        # === Test 6: Empty data block ===
        print("\n--- Test 6: 空数据拦截 ---")
        # Clear all CSV textareas
        page.evaluate("""() => {
            document.querySelectorAll('#partial-data-area .csv-input').forEach(ta => {
                ta.value = '';
                ta.dispatchEvent(new Event('input', { bubbles: true }));
            });
        }""")
        print("  已清空所有 CSV 数据")

        page.evaluate('document.getElementById("btn-generate").disabled = false')
        page.click("#btn-generate")
        time.sleep(1)

        status = page.text_content("#status-bar")
        blocked = "补充数据" in status or "提供" in status or "真实数据" in status
        log("空数据拦截", blocked, status)

        # === Summary ===
        print(f"\n{'='*40}")
        print(f"  通过: {PASSED}")
        print(f"  失败: {FAILED}")
        print(f"  总计: {PASSED + FAILED}")
        print(f"{'='*40}")

        browser.close()
        return FAILED == 0

ok = test()
sys.exit(0 if ok else 1)
