import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  Copy,
  Download,
  ExternalLink,
  MessageCircle,
  Printer,
  RefreshCw,
} from 'lucide-react';
import type { GymSettings } from '../../types/gym.ts';
import { apiRequest } from '../../lib/api.ts';
import { isLocalhostUrl } from '../../lib/gymLogic.ts';
import { generateQRPosterPDF } from '../../lib/exports.ts';
import { InputField, inputClass, PageSkeleton } from '../../components/BrandUI.tsx';
import { useToast } from '../../context/ToastContext.tsx';

export default function QrCodePage() {
  const { toast } = useToast();
  const [settings, setSettings] = useState<GymSettings | null>(null);
  const [regUrl, setRegUrl] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [loading, setLoading] = useState(true);

  const generateQr = useCallback(async (url: string) => {
    try {
      const dataUrl = await QRCode.toDataURL(url, {
        width: 720,
        margin: 4,
        errorCorrectionLevel: 'H',
        color: { dark: '#000000', light: '#FFFFFF' },
      });
      setQrDataUrl(dataUrl);
    } catch {
      toast('error', 'Failed to generate QR code');
    }
  }, [toast]);

  useEffect(() => {
    apiRequest<{ settings: GymSettings }>('/api/admin/settings')
      .then(async (res) => {
        setSettings(res.settings);
        // Priority: VITE_PUBLIC_SITE_URL > settings.publicRegistrationUrl > origin fallback
        const envSiteUrl = import.meta.env.VITE_PUBLIC_SITE_URL;
        let productionUrl = '';
        if (envSiteUrl && !String(envSiteUrl).includes('MY_PUBLIC_SITE_URL')) {
          productionUrl = String(envSiteUrl).replace(/\/$/, '');
        } else if (res.settings.publicRegistrationUrl) {
          productionUrl = res.settings.publicRegistrationUrl.replace(/\/$/, '');
        }
        if (!productionUrl) {
          productionUrl = `${window.location.origin}/register`;
        } else if (!productionUrl.endsWith('/register')) {
          productionUrl = `${productionUrl}/register`;
        }
        const effective = productionUrl;
        setRegUrl(effective);
        await generateQr(effective);
      })
      .catch(() => toast('error', 'Could not load QR configuration'))
      .finally(() => setLoading(false));
  }, [generateQr, toast]);

  const handleSaveAndRegenerate = async () => {
    if (!settings) return;
    try {
      const res = await apiRequest<{ settings: GymSettings }>('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({ ...settings, publicRegistrationUrl: regUrl.trim() }),
      });
      setSettings(res.settings);
      await generateQr(regUrl.trim());
      toast('success', 'QR code regenerated and saved');
    } catch (err) {
      toast('error', 'Invalid URL', err instanceof Error ? err.message : undefined);
    }
  };

  const handleDownloadPNG = () => {
    if (!qrDataUrl) return;
    const link = document.createElement('a');
    link.href = qrDataUrl;
    link.download = 'MUFSA-GYM-Registration-QR.png';
    link.click();
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(regUrl);
      toast('success', 'Registration link copied');
    } catch {
      toast('error', 'Could not copy link');
    }
  };

  if (loading || !settings) return <PageSkeleton rows={4} />;

  const isLocal = isLocalhostUrl(regUrl);
  const shareUrl = `https://wa.me/?text=${encodeURIComponent(
    `Welcome to ${settings.gymName}! Register online in 2 minutes: ${regUrl}`,
  )}`;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-start">
      {/* Live Printable Poster Preview */}
      <div className="rounded-2xl bg-[#080808] border border-white/12 p-8 sm:p-10 text-center space-y-5 shadow-2xl">
        <div className="h-1.5 w-24 mx-auto rounded-full bg-[#8B5CF6]" />
        <div>
          <h2 className="font-display text-3xl font-bold tracking-tight text-white">
            {settings.gymName}
          </h2>
          <p className="text-xs font-medium text-[#A78BFA] tracking-widest mt-1">
            {settings.tagline}
          </p>
        </div>

        <p className="font-display text-lg font-semibold text-white pt-2">
          SCAN TO REGISTER
        </p>

        <div className="bg-white rounded-2xl p-4 w-fit mx-auto shadow-xl">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt="MUFSA GYM customer registration QR code"
              className="w-60 h-60 sm:w-64 sm:h-64 block"
            />
          ) : (
            <div className="w-64 h-64 bg-zinc-200 animate-pulse rounded-xl" />
          )}
        </div>

        <div className="space-y-1">
          <p className="text-sm text-zinc-200">Register using your mobile phone.</p>
          <p className="text-xs text-[#A1A1AA]">No app install or account required.</p>
        </div>
        <p className="font-mono text-[11px] text-[#A78BFA] break-all">{regUrl}</p>
      </div>

      {/* Controls */}
      <div className="space-y-5">
        {isLocal && (
          <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 p-4 flex items-start gap-3 text-xs text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              This QR code currently points to a localhost URL. Before printing a permanent
              reception poster, enter your deployed public domain URL below and click Regenerate.
            </p>
          </div>
        )}

        <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-6 space-y-4">
          <InputField label="Public Registration URL" hint="Permanent QR target">
            <input
              type="url"
              value={regUrl}
              onChange={(e) => setRegUrl(e.target.value)}
              placeholder="https://your-gym-domain.vercel.app/register"
              className={inputClass}
            />
          </InputField>

          <button
            type="button"
            onClick={handleSaveAndRegenerate}
            className="w-full h-10 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-white text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Save URL & Regenerate QR
          </button>
        </div>

        <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-6 space-y-3">
          <h3 className="font-display text-sm font-semibold text-white mb-2">Download & Share</h3>
          <button
            type="button"
            onClick={() => void generateQRPosterPDF(regUrl, settings)}
            className="w-full h-11 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-white text-xs font-medium inline-flex items-center justify-center gap-2"
          >
            <Printer className="w-4 h-4" />
            Download Printable A4 Poster (PDF)
          </button>
          <button
            type="button"
            onClick={handleDownloadPNG}
            className="w-full h-10 rounded-lg bg-[#0D0D10] border border-white/12 hover:bg-white/5 text-zinc-200 text-xs font-medium inline-flex items-center justify-center gap-2"
          >
            <Download className="w-4 h-4 text-[#8B5CF6]" />
            Download QR Image (PNG)
          </button>
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={handleCopyLink}
              className="h-10 rounded-lg bg-[#0D0D10] border border-white/12 hover:bg-white/5 text-zinc-200 text-xs font-medium inline-flex items-center justify-center gap-1.5"
            >
              <Copy className="w-3.5 h-3.5 text-[#8B5CF6]" />
              Copy Link
            </button>
            <a
              href={shareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="h-10 rounded-lg bg-[#0D0D10] border border-white/12 hover:bg-white/5 text-emerald-300 text-xs font-medium inline-flex items-center justify-center gap-1.5"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              Share WhatsApp
            </a>
          </div>
          <Link
            to="/register"
            className="w-full h-10 rounded-lg border border-white/10 hover:bg-white/5 text-[#A78BFA] text-xs font-medium inline-flex items-center justify-center gap-1.5"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Preview Registration Form
          </Link>
        </div>
      </div>
    </div>
  );
}
