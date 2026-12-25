"""核心逻辑：链接解析、单条/批量下载、增量去重。GUI 与命令行共用。"""
import io
import json
import os
import re
import time
import urllib.parse
import urllib.request

try:
    from PIL import Image
except ImportError:
    Image = None

MOBILE_UA = ('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) '
             'AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 '
             'Mobile/15E148 Safari/604.1')
DETAIL_API = 'https://api.amemv.com/aweme/v1/aweme/detail/'


def safe_name(s):
    return re.sub(r'[\\/:*?"<>|]', '_', (s or 'unknown')).strip().lstrip('@')[:60] or 'unknown'


def fetch(url, headers, timeout=60, retries=4):
    last = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers=headers)
            return urllib.request.urlopen(req, timeout=timeout).read()
        except Exception as e:
            last = e
            if 'IncompleteRead' in type(e).__name__ and attempt >= 1:
                break  # 代理截断重试无用，尽早走 curl 兜底
            time.sleep(2 * (attempt + 1))
    # urllib 反复失败（如代理截断 IncompleteRead）时用 curl 兜底
    try:
        import shutil
        import subprocess
        if shutil.which('curl'):
            cmd = ['curl', '-sL', '--fail', '--max-time', str(timeout)]
            for k, v in headers.items():
                cmd += ['-H', f'{k}: {v}']
            cmd.append(url)
            out = subprocess.run(cmd, capture_output=True, timeout=timeout + 10)
            if out.returncode == 0 and out.stdout:
                return out.stdout
    except Exception:
        pass
    raise last


def fetch_detail(aweme_id):
    url = DETAIL_API + '?' + urllib.parse.urlencode({
        'aweme_id': aweme_id, 'aid': 6383,
        'device_platform': 'web', 'version_code': 190500,
    })
    return json.loads(fetch(url, {'User-Agent': MOBILE_UA}, timeout=30))


_ID_PATTERNS = [
    re.compile(r'/(?:note|video|share/(?:note|video))/(\d{15,25})'),
    re.compile(r'[?&](?:modal_id|aweme_id|item_id)=(\d{15,25})'),
    re.compile(r'\b(\d{18,20})\b'),
]


def _id_from_url(url):
    for pat in _ID_PATTERNS[:2]:
        m = pat.search(url)
        if m:
            return m.group(1)
    return None


def resolve_aweme_id(text):
    """从分享文案/链接/短链接/纯ID 解析作品 ID，失败返回 None。

    支持：整段分享文案（自动提取其中链接）、v.douyin.com 短链接、
    douyin.com/note|video/ID、iesdouyin 分享链接、纯数字 ID。
    """
    if not text:
        return None
    text = text.strip()
    if re.fullmatch(r'\d{15,25}', text):
        return text
    urls = re.findall(r'https?://[^\s，。；、）)]+', text)
    for url in urls or [text]:
        aid = _id_from_url(url)
        if aid:
            return aid
    for url in urls:
        # 短链接：跟随重定向后从最终 URL 提取
        try:
            req = urllib.request.Request(url, headers={'User-Agent': MOBILE_UA})
            with urllib.request.urlopen(req, timeout=20) as resp:
                aid = _id_from_url(resp.geturl())
                if aid:
                    return aid
                body = resp.read(200000).decode('utf-8', 'ignore')
                m = re.search(r'"aweme_id"\s*:\s*"?(\d{15,25})', body)
                if m:
                    return m.group(1)
        except Exception:
            continue
    m = _ID_PATTERNS[2].search(text)
    return m.group(1) if m else None


def download_image(urls, path):
    jpeg = [u for u in urls if u.split('?')[0].endswith('.jpeg')]
    ordered = jpeg + [u for u in urls if u not in jpeg]
    last = None
    for u in ordered:
        try:
            data = fetch(u, {'User-Agent': 'Mozilla/5.0',
                             'Referer': 'https://www.douyin.com/'})
            with open(path, 'wb') as f:
                f.write(data)
            return data
        except Exception as e:
            last = e
    raise last


def download_work(aweme_id, out_dir, author_hint='', title_hint=''):
    """下载单条作品整组图片。返回结果 dict:
    {status: ok|video|deleted_or_private, author, images, folder, not_original, evidence}
    """
    resp = fetch_detail(aweme_id)
    detail = resp.get('aweme_detail') or {}
    author = safe_name(author_hint or (detail.get('author') or {}).get('nickname'))
    aweme_type = detail.get('aweme_type')
    images = detail.get('images') or []
    if aweme_type == 0:
        return {'status': 'video', 'author': author, 'images': 0}
    if not images:
        return {'status': 'deleted_or_private', 'author': author, 'images': 0,
                'evidence': {'status_code': resp.get('status_code'),
                             'has_detail': bool(detail), 'aweme_type': aweme_type}}
    folder = os.path.join(out_dir, f'{author}_{aweme_id}')
    os.makedirs(folder, exist_ok=True)
    saved, not_original = 0, []
    for i, im in enumerate(images, 1):
        urls = im.get('url_list') or []
        ext = '.jpeg' if any(u.split('?')[0].endswith('.jpeg') for u in urls) else '.webp'
        path = os.path.join(folder, f'{i:02d}{ext}')
        if os.path.exists(path) and os.path.getsize(path) > 0:
            saved += 1
            continue
        data = download_image(urls, path)
        if Image is not None and im.get('width') and im.get('height'):
            with Image.open(io.BytesIO(data)) as p:
                if p.size[0] < im['width'] or p.size[1] < im['height']:
                    not_original.append({'itemId': aweme_id, 'author': author, 'index': i,
                                         'got': list(p.size),
                                         'expected': [im['width'], im['height']]})
        saved += 1
    return {'status': 'ok', 'author': author, 'images': saved,
            'folder': folder, 'not_original': not_original}


def load_state(path):
    state = {'downloaded': {}, 'no_images': {}}
    if path and os.path.exists(path):
        with open(path, encoding='utf-8') as f:
            state.update(json.load(f))
    return state


def save_state(path, state):
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(state, f, ensure_ascii=False, indent=2)


def download_batch(records, out_dir, state_path, log=print, progress=None):
    """批量增量下载。progress(done, total) 回调。返回统计 dict。"""
    by_id = {}
    for r in records:
        by_id.setdefault(str(r['itemId']), r)
    state = load_state(state_path)
    todo = [r for aid, r in by_id.items()
            if aid not in state['downloaded'] and aid not in state['no_images']]
    log(f'清单 {len(records)} 条，去重 {len(by_id)} 条，'
        f'已下载 {len(state["downloaded"])} 条，待下载 {len(todo)} 条')
    os.makedirs(out_dir, exist_ok=True)
    ok_works = ok_images = failed = 0
    not_original = []
    for idx, work in enumerate(todo, 1):
        aid = str(work['itemId'])
        try:
            r = download_work(aid, out_dir, work.get('author', ''), work.get('title', ''))
            if r['status'] == 'ok':
                state['downloaded'][aid] = {'author': r['author'], 'images': r['images']}
                ok_works += 1
                ok_images += r['images']
                not_original += r.get('not_original', [])
                log(f'{idx}/{len(todo)} {r["author"]} {aid} {r["images"]} 张 ✓')
            else:
                state['no_images'][aid] = {
                    'author': r['author'], 'title': work.get('title', ''),
                    'reason': r['status'], 'evidence': r.get('evidence', {})}
                label = '视频，跳过' if r['status'] == 'video' else '已删除/私密，跳过'
                log(f'{idx}/{len(todo)} {r["author"]} {aid} {label}')
        except Exception as e:
            failed += 1
            log(f'{idx}/{len(todo)} {aid} 失败（下次运行自动重试）: {e}')
        save_state(state_path, state)
        if progress:
            progress(idx, len(todo))
        time.sleep(0.3)
    with open(os.path.join(out_dir, 'no_images.json'), 'w', encoding='utf-8') as f:
        json.dump(state['no_images'], f, ensure_ascii=False, indent=2)
    if not_original:
        with open(os.path.join(out_dir, 'not_original.json'), 'w', encoding='utf-8') as f:
            json.dump(not_original, f, ensure_ascii=False, indent=2)
    log(f'完成：成功 {ok_works} 条 {ok_images} 张；失败 {failed} 条；'
        f'累计已下载 {len(state["downloaded"])} 条；无图/跳过 {len(state["no_images"])} 条；'
        f'非原尺寸 {len(not_original)} 张')
    return {'ok_works': ok_works, 'ok_images': ok_images, 'failed': failed,
            'total_downloaded': len(state['downloaded']),
            'no_images': len(state['no_images']), 'not_original': len(not_original)}
