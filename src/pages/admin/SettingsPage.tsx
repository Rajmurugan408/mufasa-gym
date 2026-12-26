import React, { useEffect, useState } from 'react';
import { Save, KeyRound, Download, Loader2 } from 'lucide-react';
import type { GymSettings } from '../../types/gym.ts';
import { apiRequest, getApiAuthToken } from '../../lib/api.ts';
import { InputField, inputClass, PageSkeleton, textareaClass } from '../../components/BrandUI.tsx';
import { useToast } from '../../context/ToastContext.tsx';

export default function SettingsPage() {
  const { toast } = useToast();
  const [settings, setSettings] = useState<GymSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [pwdForm, setPwdForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [changingPwd, setChangingPwd] = useState(false);
  const [downloadingZip, setDownloadingZip] = useState(false);

  const handleDownloadZip = async () => {
    setDownloadingZip(true);
    try {
      const token = getApiAuthToken();
      const res = await fetch('/api/admin/export-project-zip', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(err?.error || `Download failed (${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'mufsa-gym-project.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast('success', 'Project ZIP downloaded', 'Secrets and live database files were excluded.');
    } catch (err) {
      toast('error', 'Could not download ZIP', err instanceof Error ? err.message : undefined);
    } finally {
      setDownloadingZip(false);
    }
  };

  useEffect(() => {
    apiRequest<{ settings: GymSettings }>('/api/admin/settings')
      .then((res) => setSettings(res.settings))
      .catch(() => toast('error', 'Failed to load settings'))
      .finally(() => setLoading(false));
  }, [toast]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings || saving) return;
    setSaving(true);
    try {
      const res = await apiRequest<{ settings: GymSettings }>('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify(settings),
      });
      setSettings(res.settings);
      toast('success', 'Settings saved permanently');
    } catch (err) {
      toast('error', 'Failed to save settings', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pwdForm.newPassword.length < 8) {
      toast('error', 'New password must be at least 8 characters');
      return;
    }
    if (pwdForm.newPassword !== pwdForm.confirmPassword) {
      toast('error', 'Passwords do not match');
      return;
    }
    setChangingPwd(true);
    try {
      await apiRequest('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: pwdForm.currentPassword,
          newPassword: pwdForm.newPassword,
        }),
      });
      setPwdForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      toast('success', 'Admin password updated');
    } catch (err) {
      toast('error', 'Password update failed', err instanceof Error ? err.message : undefined);
    } finally {
      setChangingPwd(false);
    }
  };

  if (loading || !settings) return <PageSkeleton rows={6} />;

  return (
    <div className="max-w-4xl space-y-8">
      <form onSubmit={handleSaveSettings} className="rounded-xl bg-[#151518] border border-white/[0.08] p-6 space-y-5">
        <h2 className="font-display text-base font-semibold text-white">Gym Identity & Contact</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <InputField label="Gym Name" required>
            <input type="text" value={settings.gymName} onChange={(e) => setSettings({ ...settings, gymName: e.target.value })} className={inputClass} />
          </InputField>
          <InputField label="Tagline" required>
            <input type="text" value={settings.tagline} onChange={(e) => setSettings({ ...settings, tagline: e.target.value })} className={inputClass} />
          </InputField>
          <InputField label="Contact Number">
            <input type="text" value={settings.contactNumber} onChange={(e) => setSettings({ ...settings, contactNumber: e.target.value })} className={inputClass} />
          </InputField>
          <InputField label="WhatsApp Number">
            <input type="text" value={settings.whatsappNumber} onChange={(e) => setSettings({ ...settings, whatsappNumber: e.target.value })} className={inputClass} />
          </InputField>
          <InputField label="Email Address">
            <input type="email" value={settings.email} onChange={(e) => setSettings({ ...settings, email: e.target.value })} className={inputClass} />
          </InputField>
          <InputField label="Receipt Prefix" hint="e.g. RCP">
            <input type="text" value={settings.receiptPrefix} onChange={(e) => setSettings({ ...settings, receiptPrefix: e.target.value.toUpperCase() })} className={`${inputClass} font-mono`} />
          </InputField>
          <InputField label="Opening Time">
            <input type="text" value={settings.openingTime} onChange={(e) => setSettings({ ...settings, openingTime: e.target.value })} className={inputClass} />
          </InputField>
          <InputField label="Closing Time">
            <input type="text" value={settings.closingTime} onChange={(e) => setSettings({ ...settings, closingTime: e.target.value })} className={inputClass} />
          </InputField>
        </div>

        <InputField label="Gym Address">
          <textarea rows={2} value={settings.address} onChange={(e) => setSettings({ ...settings, address: e.target.value })} className={textareaClass} />
        </InputField>

        <InputField label="Public Registration URL">
          <input type="url" value={settings.publicRegistrationUrl} onChange={(e) => setSettings({ ...settings, publicRegistrationUrl: e.target.value })} placeholder="https://mufsagym.vercel.app/register" className={inputClass} />
        </InputField>

        <InputField label="Registration Terms & Conditions">
          <textarea rows={3} value={settings.registrationTerms} onChange={(e) => setSettings({ ...settings, registrationTerms: e.target.value })} className={textareaClass} />
        </InputField>

        <InputField label="Payment Receipt Footer">
          <textarea rows={2} value={settings.receiptFooter} onChange={(e) => setSettings({ ...settings, receiptFooter: e.target.value })} className={textareaClass} />
        </InputField>

        <InputField label="WhatsApp Reminder Template" hint="Use [Member Name], [Expiry Date]">
          <textarea rows={4} value={settings.reminderTemplate} onChange={(e) => setSettings({ ...settings, reminderTemplate: e.target.value })} className={textareaClass} />
        </InputField>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="h-10 px-6 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-medium text-white inline-flex items-center gap-2 disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save Gym Settings'}
          </button>
        </div>
      </form>

      <form onSubmit={handleChangePassword} className="rounded-xl bg-[#151518] border border-white/[0.08] p-6 space-y-4">
        <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-[#8B5CF6]" />
          Change Admin Password
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <InputField label="Current Password" required>
            <input type="password" required value={pwdForm.currentPassword} onChange={(e) => setPwdForm((p) => ({ ...p, currentPassword: e.target.value }))} className={inputClass} />
          </InputField>
          <InputField label="New Password" required>
            <input type="password" required value={pwdForm.newPassword} onChange={(e) => setPwdForm((p) => ({ ...p, newPassword: e.target.value }))} className={inputClass} />
          </InputField>
          <InputField label="Confirm Password" required>
            <input type="password" required value={pwdForm.confirmPassword} onChange={(e) => setPwdForm((p) => ({ ...p, confirmPassword: e.target.value }))} className={inputClass} />
          </InputField>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={changingPwd}
            className="h-10 px-5 rounded-lg bg-[#1C1C21] hover:bg-white/10 border border-white/12 text-xs font-medium text-white disabled:opacity-60"
          >
            {changingPwd ? 'Updating...' : 'Update Password'}
          </button>
        </div>
      </form>

      {/* Download Project Source ZIP */}
      <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="font-display text-base font-semibold text-white">Download Project ZIP</h3>
          <p className="text-xs text-[#A1A1AA] mt-1">
            Downloads the complete MUFSA GYM source code as <code className="text-zinc-200">mufsa-gym-project.zip</code> (excludes <code className="text-zinc-300">node_modules</code>, <code className="text-zinc-300">dist</code>, secrets, and local database files for safety).
          </p>
        </div>
        <button
          type="button"
          onClick={handleDownloadZip}
          disabled={downloadingZip}
          className="h-10 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white inline-flex items-center gap-2 shrink-0 disabled:opacity-60"
        >
          {downloadingZip ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Download className="w-4 h-4" />
          )}
          {downloadingZip ? 'Preparing ZIP...' : 'Download ZIP'}
        </button>
      </div>
    </div>
  );
}
