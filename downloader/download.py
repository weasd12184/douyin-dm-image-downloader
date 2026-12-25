#!/usr/bin/env python3
"""命令行版下载器（图形界面版见项目根目录 app.py）。

单条：  python3 download.py --url "粘贴抖音分享链接或文案" --out ./downloads
批量：  python3 download.py douyin_ids.json --out ./downloads
"""
import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from core import download_batch, download_work, resolve_aweme_id  # noqa: E402


def main():
    ap = argparse.ArgumentParser(description='抖音图文原图下载（无水印）')
    ap.add_argument('input', nargs='?', help='提取脚本导出的 douyin_ids.json（批量模式）')
    ap.add_argument('--url', help='单条模式：抖音分享链接/短链接/分享文案/作品ID')
    ap.add_argument('--out', default='downloads', help='图片保存目录（默认 downloads）')
    ap.add_argument('--state', default='state.json', help='已下载清单（默认 state.json）')
    ap.add_argument('--dry-run', action='store_true', help='批量模式只统计待下载数量')
    args = ap.parse_args()

    if args.url:
        aid = resolve_aweme_id(args.url)
        if not aid:
            print('没能从输入里解析出作品 ID，请确认链接完整')
            return 1
        print(f'作品 ID: {aid}，下载中…')
        r = download_work(aid, args.out)
        if r['status'] == 'ok':
            print(f'完成：{r["author"]} 共 {r["images"]} 张 → {r["folder"]}')
        elif r['status'] == 'video':
            print('这条是视频，本工具只下载图文，已跳过')
        else:
            print('这条作品已删除或设为私密，服务器上没有图片，下不了')
        return 0

    if not args.input:
        ap.print_help()
        return 1
    with open(args.input, encoding='utf-8') as f:
        records = json.load(f)
    if args.dry_run:
        ids = {str(r['itemId']) for r in records}
        print(f'清单 {len(records)} 条，去重 {len(ids)} 条')
        return 0
    download_batch(records, args.out, args.state)
    return 0


if __name__ == '__main__':
    sys.exit(main())
