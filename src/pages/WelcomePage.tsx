import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Clock, MapPin, QrCode, ShieldCheck } from 'lucide-react';
import type { MembershipPlan } from '../types/gym.ts';
import { apiRequest } from '../lib/api.ts';
import { formatINR } from '../lib/gymLogic.ts';
import { SafeImage } from '../components/BrandUI.tsx';

interface PublicSettings {
  gymName: string;
  tagline: string;
  address: string;
  contactNumber: string;
  whatsappNumber: string;
  email: string;
  openingTime: string;
  closingTime: string;
}

export default function WelcomePage() {
  const [plans, setPlans] = useState<MembershipPlan[]>([]);
  const [settings, setSettings] = useState<PublicSettings | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest<{ settings: PublicSettings; plans: MembershipPlan[] }>('/api/public/config')
      .then((res) => {
        setSettings(res.settings);
        setPlans(res.plans);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const gymName = settings?.gymName || 'MUFSA GYM';
  const tagline = settings?.tagline || 'TRAIN HARD. STAY STRONG.';

  return (
    <div className="min-h-screen bg-[#080808] text-white">
      {/* Top Bar Contract: single wordmark — concise links — single primary action */}
      <header className="sticky top-0 z-40 h-16 bg-[#080808]/90 backdrop-blur-md border-b border-white/[0.08]">
        <div className="max-w-7xl mx-auto h-full px-6 flex items-center justify-between gap-8">
          <Link
            to="/"
            className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            {gymName}
          </Link>
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#A1A1AA]">
            <a
              href="#facility"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Facility
            </a>
            <a
              href="#plans"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Plans
            </a>
            <a
              href="#how-it-works"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              How It Works
            </a>
            <Link
              to="/login"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Admin
            </Link>
          </nav>
          <Link
            to="/register"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0"
          >
            Join Now
          </Link>
        </div>
      </header>

      <main>
        {/* Hero Section */}
        <section className="relative min-h-[620px] lg:min-h-[680px] flex items-end overflow-hidden border-b border-white/[0.08]">
          <SafeImage
            src="/src/assets/images/hero_gym_floor_1798220074907.jpg"
            alt="MUFSA GYM power racks and strength training floor"
            className="absolute inset-0 w-full h-full object-cover object-center"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#080808] via-[#080808]/65 to-[#080808]/30" />
          <div className="absolute inset-0 bg-gradient-to-r from-[#080808]/95 via-[#080808]/55 to-transparent" />

          <div className="relative z-10 w-full max-w-7xl mx-auto px-6 py-20 lg:py-24">
            <p className="text-sm font-medium text-[#A78BFA] tracking-wide mb-4">
              {tagline}
            </p>
            <h1
              className="font-display font-bold tracking-tight text-white max-w-3xl leading-[1.08]"
              style={{ fontSize: 'clamp(2.5rem, 5vw, 4.25rem)', textWrap: 'balance' }}
            >
              Built for serious strength and everyday consistency.
            </h1>
            <p className="mt-5 text-base lg:text-lg text-zinc-300 max-w-xl leading-relaxed">
              Scan the reception QR code or register online from your phone in under two minutes.
              No app download or account required.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <Link
                to="/register"
                className="inline-flex items-center gap-2.5 h-12 px-6 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-white font-medium text-sm transition-colors shadow-lg shadow-[#6D28D9]/25 whitespace-nowrap"
              >
                Start Registration
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                to="/login"
                className="inline-flex items-center gap-2 h-12 px-5 rounded-lg bg-[#151518]/90 hover:bg-[#1C1C21] border border-white/15 text-zinc-100 font-medium text-sm transition-colors whitespace-nowrap"
              >
                Owner Dashboard
              </Link>
            </div>

            {settings && (
              <div className="mt-12 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-zinc-400">
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#8B5CF6]" />
                  {settings.openingTime} – {settings.closingTime}
                </span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#8B5CF6]" />
                  {settings.address}
                </span>
              </div>
            )}
          </div>
        </section>

        {/* Facility Showcase */}
        <section id="facility" className="max-w-7xl mx-auto px-6 py-20">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
            <div>
              <h2 className="font-display text-2xl md:text-3xl font-semibold tracking-tight text-white">
                Training floors built to perform
              </h2>
              <p className="text-sm text-[#A1A1AA] mt-2 max-w-xl">
                Competition-grade free weights, dedicated conditioning turf, and structured morning
                and evening batches.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
            <article className="rounded-xl bg-[#151518] border border-white/[0.08] overflow-hidden flex flex-col">
              <div className="aspect-[4/3] overflow-hidden bg-[#0D0D10]">
                <SafeImage
                  src="/src/assets/images/strength_equipment_1798220071645.jpg"
                  alt="Calibrated barbell plates and knurled dumbbells"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-6 flex-1">
                <h3 className="font-display text-lg font-semibold text-white">
                  01. Strength & Hypertrophy Floor
                </h3>
                <p className="text-sm text-[#A1A1AA] mt-2 leading-relaxed">
                  Heavy-duty power racks, Olympic bars, calibrated plates, and full dumbbell bays
                  for progressive overload training.
                </p>
              </div>
            </article>

            <article className="rounded-xl bg-[#151518] border border-white/[0.08] overflow-hidden flex flex-col">
              <div className="aspect-[4/3] overflow-hidden bg-[#0D0D10]">
                <SafeImage
                  src="/src/assets/images/cardio_training_zone_1798220074431.jpg"
                  alt="Functional turf lane with sled and battle ropes"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-6 flex-1">
                <h3 className="font-display text-lg font-semibold text-white">
                  02. Conditioning & Functional Turf
                </h3>
                <p className="text-sm text-[#A1A1AA] mt-2 leading-relaxed">
                  Indoor prowler sled lane, heavy kettlebells, and battle ropes engineered for fat
                  loss, stamina, and athletic conditioning.
                </p>
              </div>
            </article>
          </div>
        </section>

        {/* Active Membership Plans from live database */}
        <section id="plans" className="border-t border-white/[0.08] bg-[#0C0C0F]">
          <div className="max-w-7xl mx-auto px-6 py-20">
            <div className="mb-10">
              <h2 className="font-display text-2xl md:text-3xl font-semibold tracking-tight text-white">
                Membership Plans
              </h2>
              <p className="text-sm text-[#A1A1AA] mt-2 max-w-xl">
                Live pricing pulled directly from gym administration. Choose your preferred plan
                during registration and confirm payment at reception.
              </p>
            </div>

            {loading ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-52 rounded-xl bg-[#151518] border border-white/[0.06] animate-pulse" />
                ))}
              </div>
            ) : plans.length === 0 ? (
              <p className="text-sm text-[#A1A1AA]">
                Active plans will appear here once configured by the gym administrator.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                {plans.map((plan) => (
                  <div
                    key={plan.id}
                    className="rounded-xl bg-[#151518] border border-white/[0.08] p-6 flex flex-col hover:border-[#8B5CF6]/50 transition-colors"
                  >
                    <div className="text-xs text-[#A78BFA] font-medium tabular-nums">
                      {plan.durationMonths} {plan.durationMonths === 1 ? 'Month' : 'Months'}
                    </div>
                    <h3 className="font-display text-xl font-semibold text-white mt-1">
                      {plan.name}
                    </h3>
                    <div className="mt-4 font-display text-3xl font-bold text-white tabular-nums">
                      {formatINR(plan.price)}
                    </div>
                    <p className="text-sm text-[#A1A1AA] mt-3 flex-1 leading-relaxed">
                      {plan.description || 'Complete gym floor access.'}
                    </p>
                    {plan.personalTrainingIncluded && (
                      <p className="text-xs text-emerald-400 mt-3">
                        Includes personal training support
                      </p>
                    )}
                    <Link
                      to={`/register?plan=${encodeURIComponent(plan.id)}`}
                      className="mt-6 h-10 rounded-lg border border-white/12 hover:bg-[#8B5CF6] hover:border-[#8B5CF6] text-white text-sm font-medium inline-flex items-center justify-center transition-colors"
                    >
                      Select Plan
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* How Registration Works */}
        <section id="how-it-works" className="border-t border-white/[0.08] max-w-7xl mx-auto px-6 py-20">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <div>
              <QrCode className="w-5 h-5 text-[#8B5CF6] mb-3" />
              <h3 className="font-display text-lg font-semibold text-white">
                01. Scan & Register
              </h3>
              <p className="text-sm text-[#A1A1AA] mt-2 leading-relaxed">
                Scan the reception QR code on your mobile phone and complete the guided 4-step form
                with your fitness goals.
              </p>
            </div>
            <div>
              <ShieldCheck className="w-5 h-5 text-[#8B5CF6] mb-3" />
              <h3 className="font-display text-lg font-semibold text-white">
                02. Receive Registration ID
              </h3>
              <p className="text-sm text-[#A1A1AA] mt-2 leading-relaxed">
                Your submission is stored securely and immediately generates a unique reference code
                like REG-000001.
              </p>
            </div>
            <div>
              <ArrowRight className="w-5 h-5 text-[#8B5CF6] mb-3" />
              <h3 className="font-display text-lg font-semibold text-white">
                03. Activate at Reception
              </h3>
              <p className="text-sm text-[#A1A1AA] mt-2 leading-relaxed">
                Show your registration ID at the front desk to finalize payment, receive your
                receipt, and begin training.
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/[0.08] bg-[#080808] py-8">
        <div className="max-w-7xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#A1A1AA]">
          <div>
            {gymName} · {tagline}
          </div>
          <div className="flex items-center gap-6">
            <Link to="/register" className="hover:text-white transition-colors">
              Customer Registration
            </Link>
            <Link to="/login" className="hover:text-white transition-colors">
              Admin Login
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
