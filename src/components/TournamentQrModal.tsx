import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Download, QrCode, Share2, X } from 'lucide-react';

interface TournamentQrModalProps {
  slug: string;
  title: string;
  venue?: string;
  url: string;
  onClose: () => void;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    } else {
      current = test;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

export default function TournamentQrModal({
  slug,
  title,
  venue,
  url,
  onClose,
}: TournamentQrModalProps) {
  const [posterUrl, setPosterUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    const renderPoster = async () => {
      try {
        const qrCanvas = document.createElement('canvas');
        await QRCode.toCanvas(qrCanvas, url, {
          width: 460,
          margin: 2,
          color: { dark: '#060913', light: '#ffffff' },
          errorCorrectionLevel: 'H',
        });

        const canvas = document.createElement('canvas');
        const W = 840;
        const H = 1080;
        canvas.width = W;
        canvas.height = H;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        // Background stadium gradient
        const bgGrad = ctx.createLinearGradient(0, 0, W, H);
        bgGrad.addColorStop(0, '#091a14');
        bgGrad.addColorStop(0.45, '#09111e');
        bgGrad.addColorStop(1, '#060913');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, W, H);

        // Ambient lime glow
        const glow = ctx.createRadialGradient(W / 2, 160, 20, W / 2, 160, 380);
        glow.addColorStop(0, 'rgba(163, 230, 53, 0.22)');
        glow.addColorStop(1, 'rgba(163, 230, 53, 0)');
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, W, H);

        // Outer border frame
        ctx.strokeStyle = 'rgba(163, 230, 53, 0.45)';
        ctx.lineWidth = 4;
        drawRoundedRect(ctx, 24, 24, W - 48, H - 48, 42);
        ctx.stroke();

        // Top Brand Pill
        drawRoundedRect(ctx, W / 2 - 120, 64, 240, 48, 24);
        ctx.fillStyle = 'rgba(163, 230, 53, 0.16)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(163, 230, 53, 0.5)';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.font = '800 26px "Noto Sans Bengali", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffffff';
        ctx.fillText('KhelaLive ⚽', W / 2, 89);

        // Tournament Title
        ctx.font = '800 44px "Noto Serif Bengali", "Noto Sans Bengali", sans-serif';
        ctx.fillStyle = '#ffffff';
        const titleLines = wrapLines(ctx, title, W - 120, 2);
        let y = titleLines.length > 1 ? 168 : 192;
        for (const line of titleLines) {
          ctx.fillText(line, W / 2, y);
          y += 54;
        }

        // Venue subtitle
        if (venue) {
          ctx.font = '600 24px "Noto Sans Bengali", sans-serif';
          ctx.fillStyle = '#94a3b8';
          ctx.fillText(`📍 ${venue.slice(0, 46)}`, W / 2, y + 10);
        }

        // Crisp White QR Container
        const qrBoxSize = 510;
        const qrBoxX = (W - qrBoxSize) / 2;
        const qrBoxY = 300;
        ctx.shadowColor = 'rgba(163, 230, 53, 0.25)';
        ctx.shadowBlur = 40;
        drawRoundedRect(ctx, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 36);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.shadowBlur = 0;

        // Draw QR Canvas centered inside white box
        ctx.drawImage(qrCanvas, qrBoxX + 25, qrBoxY + 25, 460, 460);

        // Bottom CTA Pill
        drawRoundedRect(ctx, W / 2 - 250, 868, 500, 62, 31);
        ctx.fillStyle = '#a3e635';
        ctx.fill();
        ctx.font = '800 26px "Noto Sans Bengali", sans-serif';
        ctx.fillStyle = '#060913';
        ctx.fillText('স্ক্যান করে লাইভ স্কোর ও ব্র্যাকেট দেখুন', W / 2, 900);

        // Short URL footer
        ctx.font = '600 20px monospace';
        ctx.fillStyle = '#94a3b8';
        const cleanUrl = url.replace(/^https?:\/\//, '');
        ctx.fillText(cleanUrl.slice(0, 52), W / 2, 978);

        if (active) {
          setPosterUrl(canvas.toDataURL('image/png'));
        }
      } catch {
        // ignore render error
      }
    };
    void renderPoster();
    return () => {
      active = false;
    };
  }, [title, venue, url]);

  const handleDownload = () => {
    if (!posterUrl) return;
    const a = document.createElement('a');
    a.href = posterUrl;
    a.download = `khelalive-${slug}-qr.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleShare = async () => {
    try {
      if (posterUrl && navigator.share && navigator.canShare) {
        const res = await fetch(posterUrl);
        const blob = await res.blob();
        const file = new File([blob], `khelalive-${slug}-qr.png`, { type: 'image/png' });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({
            title,
            text: `${title} — লাইভ স্কোর ও ব্র্যাকেট দেখুন`,
            url,
            files: [file],
          });
          return;
        }
      }
      if (navigator.share) {
        await navigator.share({ title, url });
      }
    } catch {
      // ignore cancel
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#040714]/85 backdrop-blur-md"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-white/15 bg-[#0b1120] p-5 space-y-4 shadow-2xl"
      >
        <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-[#a3e635]/15 border border-[#a3e635]/35 grid place-items-center text-[#a3e635]">
              <QrCode className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bangla-display text-base font-bold text-white">
                টুর্নামেন্ট QR কোড
              </h3>
              <p className="text-[11px] text-[#8d97c4] truncate max-w-[230px]">{title}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/[0.06] text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex justify-center">
          {posterUrl ? (
            <img
              src={posterUrl}
              alt={`${title} QR Code`}
              className="w-full max-w-[300px] rounded-2xl border border-white/15 shadow-xl"
            />
          ) : (
            <div className="w-[280px] h-[360px] rounded-2xl border border-white/10 bg-white/[0.03] grid place-items-center text-xs text-[#8d97c4]">
              QR কোড তৈরি হচ্ছে...
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={!posterUrl}
            onClick={handleDownload}
            className="min-h-[44px] px-4 rounded-xl text-xs font-extrabold bg-[#a3e635] text-slate-950 hover:bg-[#bef264] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
          >
            <Download className="w-4 h-4" />
            ছবি ডাউনলোড
          </button>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(url).catch(() => {});
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }}
            className="min-h-[44px] px-4 rounded-xl text-xs font-semibold border border-white/15 bg-white/[0.06] text-white hover:bg-white/10 inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-4 h-4 text-[#a3e635]" />
                লিংক কপি হয়েছে
              </>
            ) : (
              <>
                <Copy className="w-4 h-4 text-cyan-300" />
                লিংক কপি
              </>
            )}
          </button>
        </div>

        {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
          <button
            type="button"
            onClick={() => void handleShare()}
            className="w-full min-h-[40px] px-4 rounded-xl text-xs font-semibold border border-[#a3e635]/30 bg-[#a3e635]/10 text-[#a3e635] hover:bg-[#a3e635]/20 inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" />
            QR ছবি শেয়ার করুন
          </button>
        )}
      </div>
    </div>
  );
}
