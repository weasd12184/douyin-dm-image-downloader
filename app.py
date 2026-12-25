#!/usr/bin/env python3
"""抖音图文下载器 — 图形界面版。

运行：python3 app.py（需要 Python 3.8+，Windows 官方安装包自带 tkinter）
单条：粘贴分享链接点「下载这一条」。
批量：选择提取清单 douyin_ids.json，选保存文件夹，点「开始批量下载」，
      已下载过的自动跳过（增量），清单文件也可以直接拖到窗口上
      （拖放需要可选组件 tkinterdnd2，没装也能用选择按钮）。
"""
import json
import os
import queue
import sys
import threading
import tkinter as tk
from tkinter import filedialog, messagebox, ttk

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'downloader'))
from core import download_batch, download_work, resolve_aweme_id  # noqa: E402

try:
    from tkinterdnd2 import DND_FILES, TkinterDnD
    Root = TkinterDnD.Tk
    HAS_DND = True
except ImportError:
    Root = tk.Tk
    HAS_DND = False


class App(Root):
    def __init__(self):
        super().__init__()
        self.title('抖音图文下载器')
        self.geometry('640x560')
        self.minsize(560, 480)
        self.log_queue = queue.Queue()
        self.busy = False
        self._build()
        self.after(100, self._poll_log)

    def _build(self):
        pad = {'padx': 12, 'pady': 6}
        # —— 单条下载（最显眼）——
        f1 = ttk.LabelFrame(self, text='单条下载：刷到好看的，粘贴链接就行')
        f1.pack(fill='x', **pad)
        self.url_var = tk.StringVar()
        entry = ttk.Entry(f1, textvariable=self.url_var, font=('', 12))
        entry.pack(fill='x', padx=10, pady=(10, 6))
        entry.bind('<Return>', lambda e: self.start_single())
        ttk.Label(f1, text='支持：分享链接 / 短链接 / 整段分享文案 / 作品ID；视频会自动识别跳过',
                  foreground='#666').pack(anchor='w', padx=10)
        self.single_btn = ttk.Button(f1, text='下载这一条', command=self.start_single)
        self.single_btn.pack(fill='x', padx=10, pady=10)

        # —— 保存位置 ——
        f2 = ttk.LabelFrame(self, text='保存到')
        f2.pack(fill='x', **pad)
        self.out_var = tk.StringVar(value=os.path.join(os.path.expanduser('~'), '抖音图文'))
        ttk.Entry(f2, textvariable=self.out_var).pack(side='left', fill='x', expand=True, padx=10, pady=10)
        ttk.Button(f2, text='选择文件夹', command=self.pick_out).pack(side='right', padx=10)

        # —— 批量下载 ——
        f3 = ttk.LabelFrame(self, text='批量下载：私信提取清单')
        f3.pack(fill='x', **pad)
        self.list_var = tk.StringVar()
        ttk.Entry(f3, textvariable=self.list_var).pack(side='left', fill='x', expand=True, padx=10, pady=10)
        ttk.Button(f3, text='选择清单 JSON', command=self.pick_list).pack(side='right', padx=10)
        hint = '清单由书签/油猴提取面板导出（douyin_ids.json）；已下载过的自动跳过，只补新增'
        if HAS_DND:
            hint += '；也可以把清单文件直接拖到本窗口'
        ttk.Label(f3, text=hint, foreground='#666').pack(anchor='w', padx=10)
        self.batch_btn = ttk.Button(f3, text='开始批量下载', command=self.start_batch)
        self.batch_btn.pack(fill='x', padx=10, pady=10)

        # —— 进度与日志 ——
        self.progress = ttk.Progressbar(self, mode='determinate')
        self.progress.pack(fill='x', **pad)
        self.log_text = tk.Text(self, height=12, state='disabled', font=('', 10))
        self.log_text.pack(fill='both', expand=True, padx=12, pady=(0, 12))

        if HAS_DND:
            self.drop_target_register(DND_FILES)
            self.dnd_bind('<<Drop>>', self._on_drop)

    # ---------- 工具 ----------
    def log(self, msg):
        self.log_queue.put(('log', str(msg)))

    def _poll_log(self):
        try:
            while True:
                kind, payload = self.log_queue.get_nowait()
                if kind == 'log':
                    self.log_text.configure(state='normal')
                    self.log_text.insert('end', payload + '\n')
                    self.log_text.see('end')
                    self.log_text.configure(state='disabled')
                elif kind == 'progress':
                    done, total = payload
                    self.progress.configure(maximum=max(total, 1), value=done)
                elif kind == 'done':
                    self.busy = False
                    self.single_btn.configure(state='normal')
                    self.batch_btn.configure(state='normal')
        except queue.Empty:
            pass
        self.after(100, self._poll_log)

    def _on_drop(self, event):
        path = event.data.strip('{}').split('} {')[0]
        if path.lower().endswith('.json'):
            self.list_var.set(path)
            self.log(f'已拖入清单：{path}')

    def pick_out(self):
        d = filedialog.askdirectory(title='选择图片保存文件夹')
        if d:
            self.out_var.set(d)

    def pick_list(self):
        p = filedialog.askopenfilename(title='选择提取清单', filetypes=[('JSON 清单', '*.json')])
        if p:
            self.list_var.set(p)

    def _set_busy(self):
        self.busy = True
        self.single_btn.configure(state='disabled')
        self.batch_btn.configure(state='disabled')
        self.progress.configure(value=0)

    # ---------- 单条 ----------
    def start_single(self):
        if self.busy:
            return
        text = self.url_var.get().strip()
        if not text:
            messagebox.showinfo('提示', '先粘贴抖音分享链接')
            return
        self._set_busy()
        threading.Thread(target=self._single_worker, args=(text,), daemon=True).start()

    def _single_worker(self, text):
        try:
            aid = resolve_aweme_id(text)
            if not aid:
                self.log('没能解析出作品 ID，请确认链接完整')
                return
            self.log(f'作品 ID {aid}，下载中…')
            r = download_work(aid, self.out_var.get())
            if r['status'] == 'ok':
                self.log(f'✓ 完成：{r["author"]} 共 {r["images"]} 张原图 → {r["folder"]}')
            elif r['status'] == 'video':
                self.log('这条是视频，本工具只下载图文，已跳过')
            else:
                self.log('这条作品已删除或设为私密，服务器上没有图片，下不了')
        except Exception as e:
            self.log(f'下载失败：{e}（可重试）')
        finally:
            self.log_queue.put(('done', None))

    # ---------- 批量 ----------
    def start_batch(self):
        if self.busy:
            return
        path = self.list_var.get().strip()
        if not path or not os.path.exists(path):
            messagebox.showinfo('提示', '先选择提取清单 douyin_ids.json')
            return
        self._set_busy()
        threading.Thread(target=self._batch_worker, args=(path,), daemon=True).start()

    def _batch_worker(self, path):
        try:
            with open(path, encoding='utf-8') as f:
                records = json.load(f)
            out = self.out_var.get()
            state_path = os.path.join(out, '.download_state.json')
            os.makedirs(out, exist_ok=True)
            download_batch(
                records, out, state_path, log=self.log,
                progress=lambda d, t: self.log_queue.put(('progress', (d, t))))
        except Exception as e:
            self.log(f'批量下载出错：{e}')
        finally:
            self.log_queue.put(('done', None))


if __name__ == '__main__':
    App().mainloop()
