'use client';
import {useState} from 'react';
import {request} from '../../lib/editor';
import type {PublishKit} from '../../lib/manuscript-tools';
import {Modal} from '../Modal';
import {useToast} from '../ToastContext';
import {AlertCircle,Sparkles,Spinner} from '../Icons';

const PLATFORMS = [
  {id: 'general', label: '全平台通用'},
  {id: 'douyin', label: '抖音 / 快手'},
  {id: 'xiaohongshu', label: '小红书'},
  {id: 'bilibili', label: 'B站 / YouTube'},
  {id: 'wechat', label: '公众号 / 视频号'},
] as const;

export function PublishKitModal({
  open,
  title,
  source,
  onClose,
}: {
  open: boolean;
  title: string;
  source: string;
  onClose: () => void;
}) {
  const toast = useToast();
  const [platform, setPlatform] = useState<(typeof PLATFORMS)[number]['id']>('general');
  const [loading, setLoading] = useState(false);
  const [kit, setKit] = useState<PublishKit | null>(null);
  const [error, setError] = useState('');

  async function generate(plat = platform) {
    if (!source.trim() || loading) return;
    setPlatform(plat);
    setLoading(true);
    setError('');
    try {
      const res = await request<{kit: PublishKit}>('/api/manuscripts/publish-kit', {
        title,
        source_text: source,
        platform: plat,
      });
      setKit(res.kit);
    } catch (e) {
      setError(e instanceof Error ? e.message : '生成发布套件失败');
    } finally {
      setLoading(false);
    }
  }

  function copyText(text: string, label: string) {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(text).then(() => toast(`已复制${label}`, {variant: 'success', duration: 1800}));
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="多平台发布套件（标题 · 封面 · 简介 · 标签 · 置顶评论）"
      maxWidth="760px"
      footer={<button type="button" className="dk-btn-primary" onClick={onClose}>关闭</button>}
    >
      <div className="pk-pane">
        <div className="pk-topbar">
          <div className="dk-segmented">
            {PLATFORMS.map(p => (
              <button
                key={p.id}
                type="button"
                className={`dk-seg-btn${platform === p.id ? ' is-active' : ''}`}
                onClick={() => setPlatform(p.id)}
              >
                {p.label}
              </button>
            ))}
          </div>
          <button type="button" className="dk-btn-primary" disabled={loading || !source.trim()} onClick={() => void generate(platform)}>
            {loading ? <><Spinner size={12} className="icon-spin"/> 生成中…</> : <><Sparkles size={12}/> 一键生成</>}
          </button>
        </div>

        {error && <p role="alert" className="dk-alert-bar"><AlertCircle size={14}/> {error}</p>}

        {!kit && !loading && (
          <p className="pk-empty">
            选择目标平台后点击「一键生成」，自动产出 5 个高点击标题、封面主副大字、简介、话题标签与置顶引导评论。
          </p>
        )}

        {kit && (
          <div className="pk-body">
            <div className="pk-card">
              <div className="pk-card-head">
                <b>封面大字</b>
                <button type="button" className="dk-btn-ghost" onClick={() => copyText(`${kit.cover_main}\n${kit.cover_sub}`, '封面大字')}>复制</button>
              </div>
              <div className="pk-cover">
                <strong>{kit.cover_main}</strong>
                {kit.cover_sub && <span>{kit.cover_sub}</span>}
              </div>
            </div>

            <div className="pk-card">
              <div className="pk-card-head"><b>5 个高点击标题候选</b></div>
              <div className="pk-titles">
                {kit.titles.map((t, i) => (
                  <div key={i} className="pk-title-row">
                    <span>{i + 1}. {t}</span>
                    <button type="button" className="dk-btn-ghost" onClick={() => copyText(t, '标题')}>复制</button>
                  </div>
                ))}
              </div>
            </div>

            <div className="pk-card">
              <div className="pk-card-head">
                <b>视频简介 / 正文摘要</b>
                <button type="button" className="dk-btn-ghost" onClick={() => copyText(kit.summary, '简介')}>复制</button>
              </div>
              <p className="pk-text">{kit.summary}</p>
            </div>

            <div className="pk-card">
              <div className="pk-card-head">
                <b>话题标签</b>
                <button type="button" className="dk-btn-ghost" onClick={() => copyText(kit.tags.map(t => `#${t}`).join(' '), '话题标签')}>复制全部</button>
              </div>
              <div className="pk-tags">
                {kit.tags.map(t => <span key={t} className="pk-tag">#{t}</span>)}
              </div>
            </div>

            <div className="pk-card">
              <div className="pk-card-head">
                <b>置顶引导评论</b>
                <button type="button" className="dk-btn-ghost" onClick={() => copyText(kit.pinned_comment, '置顶评论')}>复制</button>
              </div>
              <p className="pk-text">{kit.pinned_comment}</p>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
