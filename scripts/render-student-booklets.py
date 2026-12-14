#!/usr/bin/env python3
"""Render a protected Exam connector bundle to two PDFs; never upload or print."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess
import tempfile
import threading
from urllib.parse import parse_qs, urlsplit
from playwright.sync_api import sync_playwright

EXAM_SITE = 'https://exam.lrnr.jp/'
EXAM_WORKER = 'https://medical-exam-worker.ryoxsakai.workers.dev'
ANSWER_FIELDS = {'解答', '全訳', '解説'}
COMMON = {
    'pr-page-numbers', 'pr-hide-labels', 'pr-question-exam-break',
    'pr-hide-head-q', 'pr-hide-head-a', 'pr-linenum', 'pr-line-refs',
    'pr-optimize-choices', 'pr-optimize-answers', 'pr-optimize-footnotes',
    'pr-compact-commentary', 'pr-grayscale',
}


def fetch_assets(root):
    def fetch(rel):
        path = urlsplit(rel).path if rel else 'index.html'
        assert not path.startswith('/') and '..' not in Path(path).parts
        dest = root / path
        if not dest.is_file():
            dest.parent.mkdir(parents=True, exist_ok=True)
            subprocess.run(['curl', '-LfSs', '--max-time', '30', EXAM_SITE + rel,
                            '-o', str(dest)], check=True)
    fetch('')
    rels = set(re.findall(r'(?:src|href)="(assets/[^"]+)"',
                         (root / 'index.html').read_text()))
    rels.add('assets/vendor/pagedjs/paged.min.js')
    with ThreadPoolExecutor(max_workers=8) as pool:
        list(pool.map(fetch, rels))


def image_bytes(src, href):
    grant = urlsplit(href)
    params = parse_qs(grant.query)
    if not (grant.scheme == 'https' and grant.netloc == 'exam.lrnr.jp' and not grant.fragment
            and grant.path == '/api/print-asset/' + src.removeprefix('/api/image/')
            and set(params) == {'exp', 'sig'}
            and len(params['exp']) == len(params['sig']) == 1
            and re.fullmatch(r'[0-9]{1,14}', params['exp'][0])
            and re.fullmatch(r'[a-zA-Z0-9_-]{43}', params['sig'][0])):
        raise ValueError('Exam image grant does not match the requested image')
    # Keep the signed URL out of process arguments. Never follow redirects.
    with tempfile.TemporaryDirectory(prefix='exam-protected-image-') as tmp:
        dest = Path(tmp) / 'image'
        result = subprocess.run(
            ['curl', '-fsS', '--proto', '=https', '--max-time', '25',
             '--max-filesize', str(10 * 1024 * 1024), '--output', str(dest),
             '--write-out', '%{http_code} %{content_type}', '--config', '-'],
            input='url = ' + json.dumps(href) + '\n', text=True, capture_output=True)
        if result.returncode or not result.stdout.startswith('200 image/') or not dest.is_file():
            raise ValueError('Exam denied the booklets image or the grant expired; re-read Exam via the connector')
        data = dest.read_bytes()
    if not data or len(data) > 10 * 1024 * 1024:
        raise ValueError('Unexpected Exam image size')
    return data


def render(browser, origin, root, record, duration, image_grants, target, teacher=False, font_size="xs"):
    ex = record['exam']
    p = browser.new_page(viewport={'width': 1363, 'height': 1000})
    p.set_default_timeout(10000)

    sources = set()
    for question in ex['questions']:
        for field, value in question.items():
            if field.endswith('_text') and isinstance(value, str):
                sources.update(re.findall(r'/api/images?/[a-zA-Z0-9/_.-]+', value))
    images = {}
    def get_image(src):
        if '..' in src.split('/') or not Path(src).suffix:
            raise ValueError('Invalid Exam image reference')
        path = root / 'images' / (sha256(src.encode()).hexdigest() + Path(src).suffix)
        path.parent.mkdir(exist_ok=True)
        if not path.is_file():
            grant = image_grants.get(src)
            if not grant:
                raise ValueError('Missing Exam connector image grant; the public API is not a fallback')
            path.write_bytes(image_bytes(src, grant))
        return src, path
    with ThreadPoolExecutor(max_workers=5) as pool:
        images.update(pool.map(get_image, sources))

    def api(route):
        key = urlsplit(route.request.url).path
        if (route.request.method == 'GET' and
                key.startswith(('/api/images/', '/api/image/'))):
            if key in images:
                route.fulfill(path=images[key], headers={'access-control-allow-origin': '*'})
            else:
                route.abort()
            return
        values = {
            '/api/exams': {'exams': [{k: ex[k] for k in ('id', 'year', 'schedule', 'university_name')}]},
            f"/api/exams/{ex['id']}": record,
            f"/api/exams/{ex['id']}/print-duration": duration,
            '/api/universities': {'universities': [{'id': duration.get('university_id') or 1,
                                                    'name': ex['university_name']}]},
        }
        route.fulfill(json=values.get(key, {}),
                      headers={'access-control-allow-origin': '*',
                               'access-control-allow-headers': 'content-type'})

    try:
        p.route(EXAM_WORKER + '/api/**', api)
        p.goto(origin + '/', wait_until='domcontentloaded')
        p.locator('#main-tabs button[data-tab=print]').click()
        p.locator('#pr-tree .tree-row-uni').click()
        p.locator('#pr-tree .tree-row-year').click()
        p.locator('#pr-tree button[data-sched]').click()
        count = len(ex['questions'])
        p.wait_for_function(
            r"""n=>document.querySelector('#pr-questions-open').textContent
               .replace(/\s/g,'').includes(n+'/'+n)""", arg=count)
        p.locator('#pr-questions-open').click()
        box = p.locator('#pr-sections')
        controls = box.locator('input[data-prsec]').evaluate_all(
            'es=>es.map(e=>[e.dataset.prsec,e.checked])')
        available = {label for label, _ in controls}
        if teacher and not available & ANSWER_FIELDS:
            raise ValueError('No answer-side material')
        for label, current in controls:
            wanted = label in ANSWER_FIELDS if teacher else '解説' not in label
            if current != wanted:
                selector = 'input[data-prsec=' + json.dumps(label, ensure_ascii=False) + ']'
                box.locator('label').filter(has=p.locator(selector)).click()
        p.get_by_role('dialog', name='印刷する大問').get_by_role(
            'button', name='閉じる').first.click()
        p.locator('#pr-settings-open').click()
        if teacher:
            c = p.locator('#pr-cover')
            if c.is_checked():
                p.locator('label').filter(has=c).click()
        expected = COMMON | (set() if teacher else
                             {'pr-cover', 'pr-duration', 'pr-name-field', 'pr-answer-left'})
        for id in sorted(expected, key=lambda x: (x != 'pr-cover', x)):
            c = p.locator('#' + id)
            if not c.is_checked():
                p.locator('label').filter(has=c).click()
        actual = set(p.locator('input[id^=pr-][type=checkbox]:checked:not(:disabled)')
                     .evaluate_all('es=>es.map(e=>e.id)'))
        if actual != expected:
            raise ValueError(f'Unexpected settings: {actual ^ expected}')
        for id, value in (('pr-page-number-style', 'wide-hyphen'),
                          ('pr-fontsize', font_size), ('pr-lineheight', '3')):
            p.locator('#'+id).select_option(value)
        # Follow the app's own print pipeline, without sending a printer job.
        p.evaluate("""()=>{const prepare=window.PrintBooklet.prepare;
          window.PrintBooklet.prepare=async(...a)=>{let f=await prepare(...a);
          f.contentWindow.print=()=>{window.pdfReady=true};return f;};}""")
        p.locator('#btn-print-run-2').click()
        p.wait_for_function('window.pdfReady===true', timeout=60000)
        frame = p.frame_locator('iframe[title="冊子印刷用ドキュメント"]').locator('html')
        labels = frame.locator('.print-part-a .print-field-label').all_text_contents()
        problem_present = frame.locator('.print-part-q').count() > 0
        cover_present = frame.locator('.print-cover').count() > 0
        pages = frame.evaluate("""h=>[...h.querySelectorAll('.pagedjs_page')].map((e,i)=>({
            n:i+1, answer:!!e.querySelector('[data-booklet-answer-start]'),
            blank:e.classList.contains('pagedjs_blank_page'),
            folio:e.querySelector('.booklet-folio')?.textContent??null}))""")
        bad_images = frame.locator('.pagedjs_page_content img').evaluate_all(
            'es=>es.filter(e=>!e.complete||!e.naturalWidth).map(e=>e.src)')
        if bad_images or not pages or not frame.locator('.lh-3').count():
            raise ValueError(f'Print validation failed: {len(bad_images)} missing figures, {len(pages)} pages')
        answer_page = next((p['n'] for p in pages if p['answer']), None)
        if teacher:
            assert not problem_present and not cover_present and answer_page == 1
            assert set(labels) == (ANSWER_FIELDS & available)
            assert not any(x['blank'] for x in pages)
        else:
            assert cover_present and problem_present
            assert not any('解説' in x for x in labels)
            assert answer_page is None or answer_page % 2 == 0
        markup = frame.evaluate('e=>"<!doctype html>"+e.outerHTML')
        markup = re.sub(r'<script\b[^>]*>.*?</script>', '', markup, flags=re.S | re.I)
        html_name = 'teacher-export.html' if teacher else 'student-export.html'
        (root / html_name).write_text(markup)
        p.goto(origin + '/' + html_name, wait_until='load', timeout=60000)
        p.evaluate('document.fonts.ready.then(()=>true)')
        p.pdf(path=target, prefer_css_page_size=True, print_background=True,
              display_header_footer=False)
        print(json.dumps(dict(pdf=target.name, pages=len(pages), answer_page=answer_page,
                              answer_sections=labels), ensure_ascii=False))
    finally:
        p.close()


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--bundle', type=Path, required=True, help='Fresh authenticated Exam get_exam result')
    ap.add_argument('--out-dir', type=Path, required=True)
    ap.add_argument('--chromium')
    ap.add_argument('--font-size', choices=('xs','sm'), default='xs', help='Preserve the chosen Exam booklet typography')
    ap.add_argument('--stem', help='Override the base name only to distinguish colliding exams')
    ap.add_argument('--cached-assets', type=Path, help='Optional previously verified Exam frontend directory')
    a = ap.parse_args()
    bundle = json.loads(a.bundle.read_text())
    record = {'exam':bundle['exam']}
    duration = bundle['print']['duration']
    image_grants = bundle['print']['assets']
    ex = record['exam']
    if not isinstance(duration, dict) or not isinstance(image_grants, dict):
        raise ValueError('Print data is missing; retrieve a fresh bundle from the authenticated Exam connector')
    nums = [q['question_number'] for q in ex['questions']]
    assert nums and all(type(x) is int and x > 0 for x in nums) and len(set(nums)) == len(nums)
    assert int(duration['exam_id']) == int(ex['id']) and 'effective_minutes' in duration
    safe = lambda s: re.sub(r'[<>:"/\\|?*\x00-\x1f]', ' ', str(s)).strip()
    year = str(ex['year'])
    if not re.fullmatch(r'[0-9]{4}', year):
        ap.error('Expected a 4-digit exam year')
    stem = safe(a.stem or (year + str(ex['university_name'])))
    if not stem.startswith(year):
        ap.error('--stem must start with the exam year')
    if not stem or stem in {'.', '..'}:
        ap.error('Invalid filename stem')
    a.out_dir.mkdir(parents=True, exist_ok=True)
    student = a.out_dir / (stem + '.pdf')
    teacher = a.out_dir / (stem + '（解答・全訳・解説）.pdf')
    if student.exists() or teacher.exists():
        ap.error('Output already exists. Use a clean directory; will not overwrite.')
    with tempfile.TemporaryDirectory(prefix='exam-booklets-') as td, sync_playwright() as pw:
        root = Path(td)
        if a.cached_assets:
            import shutil
            shutil.copyfile(a.cached_assets / 'index.html', root / 'index.html')
            shutil.copytree(a.cached_assets / 'assets', root / 'assets')
        else:
            fetch_assets(root)
        srv = ThreadingHTTPServer(('127.0.0.1', 0),
                                  partial(SimpleHTTPRequestHandler, directory=root))
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=a.chromium,
                                     args=['--disable-dev-shm-usage'])
        try:
            origin = 'http://127.0.0.1:' + str(srv.server_port)
            for dest, is_teacher in [(student, False), (teacher, True)]:
                render(browser, origin, root, record, duration, image_grants, dest, is_teacher, a.font_size)
        finally:
            browser.close()
            srv.shutdown()


if __name__ == '__main__':
    main()
