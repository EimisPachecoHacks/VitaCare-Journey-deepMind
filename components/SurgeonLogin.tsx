
import React, { useState } from 'react';
import { Stethoscope, Lock, LogIn, AlertCircle, Eye, EyeOff, ShieldCheck, Heart, Brain, Activity, Scan, Sparkles, Star, BadgeCheck, Calendar, ChevronDown, BookOpen, Video } from 'lucide-react';
import { authenticateSurgeon, DEMO_SURGEON, logAuditEvent } from '../services/supabase';
import { CASE_STUDIES } from './CaseStudies';

interface SurgeonLoginProps {
  onLogin: (surgeon: typeof DEMO_SURGEON) => void;
  onPatientAccess: () => void;
}

const SurgeonLogin: React.FC<SurgeonLoginProps> = ({ onLogin, onPatientAccess }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [caseFilter, setCaseFilter] = useState<string>('all');

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);
    await new Promise(r => setTimeout(r, 600));
    const result = authenticateSurgeon(email, password);
    if (result.success && result.surgeon) {
      logAuditEvent({
        event_type: 'surgeon_login',
        actor_email: result.surgeon.email,
        actor_name: result.surgeon.name,
        metadata: { specialty: result.surgeon.specialty },
      }).catch(() => {});
      // Notify admin via email (fire-and-forget)
      // @ts-ignore
      const backendUrl = import.meta.env?.VITE_MAIN_BACKEND_URL || 'http://localhost:9000';
      fetch(`${backendUrl}/api/notify-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ login_type: 'surgeon', name: result.surgeon.name, email: result.surgeon.email }),
      }).catch(() => {});
      onLogin(result.surgeon);
    } else {
      setError('Invalid credentials. Use the demo account below.');
    }
    setIsLoading(false);
  };

  const fillDemo = () => {
    setEmail(DEMO_SURGEON.email);
    setPassword(DEMO_SURGEON.password);
    setError('');
  };

  return (
    <div className="min-h-screen medical-grid-bg overflow-y-auto">
      {/* Hero: Login + Branding */}
      <div className="min-h-screen flex relative">
      {/* Left Panel — Branding & Visual */}
      <div className="hidden lg:flex lg:w-[55%] relative overflow-hidden flex-col justify-between p-12">
        {/* Dot pattern overlay */}
        <div className="absolute inset-0 medical-dots-bg opacity-40" />

        {/* Floating neumorphic decorations */}
        <div className="absolute top-[15%] right-[10%] w-20 h-20 neu-icon flex items-center justify-center animate-float">
          <Heart size={28} className="text-blue-400" />
        </div>
        <div className="absolute top-[40%] right-[25%] w-16 h-16 neu-icon flex items-center justify-center animate-float-slow">
          <Brain size={22} className="text-purple-400" />
        </div>
        <div className="absolute bottom-[25%] right-[15%] w-18 h-18 neu-icon flex items-center justify-center animate-float-delay" style={{width: 72, height: 72}}>
          <Activity size={26} className="text-emerald-400" />
        </div>
        <div className="absolute top-[65%] right-[40%] w-14 h-14 neu-icon flex items-center justify-center animate-float">
          <Scan size={20} className="text-blue-300" />
        </div>
        <div className="absolute top-[20%] left-[60%] w-12 h-12 neu-pill-inset flex items-center justify-center animate-float-delay">
          <Sparkles size={16} className="text-amber-400" />
        </div>

        {/* Main content */}
        <div className="relative z-10">
          <div className="flex items-center gap-3 mb-2">
            <div className="w-12 h-12 bg-gradient-to-tr from-blue-600 to-blue-800 rounded-xl flex items-center justify-center text-white shadow-lg shadow-blue-600/30">
              <Stethoscope size={24} />
            </div>
            <span className="text-2xl font-bold text-slate-800 tracking-tight">
              VitaCare<span className="font-light opacity-50">Journey</span>
            </span>
          </div>
        </div>

        <div className="relative z-10 max-w-lg">
          <h1 className="text-6xl lg:text-7xl font-serif text-slate-900 leading-tight mb-6 animate-slide-up">
            The Future of <span className="gradient-text italic">Clinical Recovery</span>
          </h1>
          <p className="text-lg text-slate-500 leading-relaxed mb-10 animate-slide-up animate-delay-1">
            A premium AI-powered surgical simulation platform with personalized recovery journeys, physiological growth milestone tracking, and voice-guided patient companions — all in one clinical suite.
          </p>

          {/* Feature pills */}
          <div className="flex flex-wrap gap-3 animate-slide-up animate-delay-2">
            {[
              { icon: Brain, label: 'Gemini AI Analysis' },
              { icon: Video, label: 'Veo 3 Video' },
              { icon: Activity, label: 'Recovery Tracking' },
              { icon: Heart, label: 'Voice Companion' },
            ].map((f, i) => (
              <div key={i} className="neu-pill px-5 py-3 flex items-center gap-2.5">
                <f.icon size={16} className="text-blue-500" />
                <span className="text-xs font-bold text-slate-600 uppercase tracking-wider">{f.label}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Bottom stats */}
        <div className="relative z-10 flex items-center gap-8 animate-slide-up animate-delay-3">
          {[
            { value: '8', label: 'Procedures' },
            { value: 'AI', label: 'Gemini 3 Pro' },
            { value: 'Veo', label: 'Veo 3.1' },
            { value: 'Live', label: 'Gemini Live 2.5' },
          ].map((stat, i) => (
            <div key={i} className="flex items-center gap-3">
              <div className="w-12 h-12 neu-icon-inset flex items-center justify-center">
                <span className="text-sm font-black text-blue-600">{stat.value}</span>
              </div>
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">{stat.label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Right Panel — Login Form */}
      <div className="flex-1 flex items-center justify-center p-6 lg:p-12">
        <div className="w-full max-w-md animate-slide-up">
          {/* Mobile logo */}
          <div className="lg:hidden text-center mb-10">
            <div className="w-16 h-16 bg-gradient-to-tr from-blue-600 to-blue-800 rounded-2xl flex items-center justify-center text-white shadow-xl shadow-blue-600/30 mx-auto mb-4">
              <Stethoscope size={28} />
            </div>
            <h2 className="text-2xl font-bold text-slate-800">VitaCare<span className="font-light opacity-50">Journey</span></h2>
          </div>

          {/* Login Card */}
          <div className="neu-raised p-10">
            <div className="flex items-center gap-3 mb-8">
              <div className="w-11 h-11 neu-icon-inset flex items-center justify-center">
                <Lock size={18} className="text-blue-600" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-800">Surgeon Sign In</h2>
                <p className="text-xs text-slate-400">Access your clinical workspace</p>
              </div>
            </div>

            <form onSubmit={handleLogin} className="space-y-5">
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Email</label>
                <div className="neu-pill-inset">
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="surgeon@clinic.com"
                    className="w-full h-14 bg-transparent px-6 text-sm font-medium text-slate-800 outline-none placeholder:text-slate-300"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Password</label>
                <div className="neu-pill-inset relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full h-14 bg-transparent px-6 pr-12 text-sm font-medium text-slate-800 outline-none placeholder:text-slate-300"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              {error && (
                <div className="flex items-center gap-2 text-red-500 text-xs font-bold bg-red-50 px-4 py-3 rounded-2xl">
                  <AlertCircle size={14} />
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={isLoading || !email || !password}
                className="w-full py-4 neu-button-primary rounded-2xl font-bold flex items-center justify-center gap-3 transition-all disabled:opacity-50 disabled:cursor-not-allowed text-sm"
              >
                {isLoading ? (
                  <span className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  <LogIn size={18} />
                )}
                {isLoading ? 'Authenticating...' : 'Sign In'}
              </button>
            </form>

            {/* Demo Credentials */}
            <div className="mt-8 p-6 bg-gradient-to-br from-blue-50 to-indigo-50 rounded-2xl border border-blue-100 relative overflow-hidden">
              <div className="absolute -right-6 -top-6 w-24 h-24 bg-blue-200/30 rounded-full blur-xl" />
              <div className="relative z-10">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center">
                      <ShieldCheck size={14} className="text-white" />
                    </div>
                    <div>
                      <span className="text-[10px] font-black text-blue-700 uppercase tracking-widest block">Hackathon Demo</span>
                      <span className="text-[9px] text-blue-400">For judges & reviewers</span>
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3 mb-4">
                  <div className="bg-white/80 rounded-xl px-4 py-3 border border-blue-100/50">
                    <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1">Email</p>
                    <p className="text-xs font-mono font-bold text-slate-800">{DEMO_SURGEON.email}</p>
                  </div>
                  <div className="bg-white/80 rounded-xl px-4 py-3 border border-blue-100/50">
                    <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1">Password</p>
                    <p className="text-xs font-mono font-bold text-slate-800">{DEMO_SURGEON.password}</p>
                  </div>
                </div>
                <button
                  onClick={fillDemo}
                  className="w-full py-3 neu-button-primary font-bold text-xs uppercase tracking-widest flex items-center justify-center gap-2"
                >
                  <Sparkles size={14} /> One-Click Demo Login
                </button>
              </div>
            </div>
          </div>

          {/* Patient Access Link */}
          <div className="mt-8 text-center">
            <div className="neu-pill inline-flex items-center gap-3 px-6 py-3">
              <span className="text-xs text-slate-400">Are you a patient?</span>
              <button
                onClick={onPatientAccess}
                className="text-xs font-bold text-blue-600 hover:text-blue-800 underline underline-offset-2 transition-colors"
              >
                Access with PIN
              </button>
            </div>
          </div>
        </div>
      </div>

        {/* Scroll indicator */}
        <div className="absolute bottom-8 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2 animate-float">
          <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Our Results</span>
          <ChevronDown size={18} className="text-blue-400" />
        </div>
      </div>

      {/* Case Studies Showcase — Below the fold */}
      <section className="relative py-24 px-6">
        <div className="absolute inset-0 medical-dots-bg opacity-20 pointer-events-none" />

        <div className="max-w-7xl mx-auto relative z-10">
          {/* Section Header */}
          <div className="text-center mb-16">
            <div className="neu-pill inline-flex items-center gap-2 px-5 py-2.5 mb-6">
              <BadgeCheck size={14} className="text-emerald-500" />
              <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Verified Clinical Results</span>
            </div>
            <h2 className="text-4xl lg:text-5xl font-serif text-slate-900 mb-4">
              Patient Success <span className="gradient-text italic">Showcase</span>
            </h2>
            <p className="text-slate-400 text-lg max-w-2xl mx-auto leading-relaxed">
              Real outcomes from our practice — showcasing the precision of AI-guided surgical planning and expert clinical execution.
            </p>
          </div>

          {/* Filter Bar */}
          <div className="flex justify-center mb-12">
            <div className="flex flex-wrap items-center justify-center gap-2 neu-raised p-2">
              {['all', 'hair_restoration', 'rhinoplasty', 'facelift', 'blepharoplasty', 'jaw_contour', 'skin_tightening', 'acne_scar_treatment', 'invisalign'].map(p => (
                <button
                  key={p}
                  onClick={() => setCaseFilter(p)}
                  className={`px-5 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${
                    caseFilter === p
                      ? 'bg-slate-800 text-white shadow-lg'
                      : 'text-slate-400 hover:bg-slate-100 hover:text-slate-600'
                  }`}
                >
                  {p === 'all' ? 'All Outcomes' : p.replace(/_/g, ' ')}
                </button>
              ))}
            </div>
          </div>

          {/* Cases Grid */}
          <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-8">
            {(caseFilter === 'all' ? CASE_STUDIES : CASE_STUDIES.filter(s => s.procedure === caseFilter)).map((study, i) => (
              <div
                key={study.id}
                className={`neu-card-white group overflow-hidden hover:shadow-2xl hover:-translate-y-2 transition-all duration-300 flex flex-col animate-slide-up animate-delay-${(i % 3) + 1}`}
              >
                {/* Before / After images */}
                <div className="p-4 grid grid-cols-2 gap-3 bg-slate-50/50">
                  <div className="relative aspect-[3/4] rounded-xl overflow-hidden ring-1 ring-slate-200">
                    <img
                      src={study.beforeImage}
                      alt="Before"
                      className="w-full h-full object-cover grayscale-[0.2] group-hover:scale-110 transition-transform duration-700"
                    />
                    <div className="absolute top-2 left-2 bg-black/70 backdrop-blur-md text-white text-[8px] font-black px-2.5 py-1 rounded-lg uppercase tracking-widest">Before</div>
                  </div>
                  <div className="relative aspect-[3/4] rounded-xl overflow-hidden ring-1 ring-blue-100 shadow-md">
                    <img
                      src={study.afterImage}
                      alt="After"
                      className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-700"
                    />
                    <div className="absolute top-2 right-2 bg-blue-600/90 backdrop-blur-md text-white text-[8px] font-black px-2.5 py-1 rounded-lg uppercase tracking-widest">After</div>
                  </div>
                </div>

                {/* Content */}
                <div className="p-6 flex flex-col flex-1">
                  {/* Rating */}
                  <div className="flex items-center gap-2 mb-3">
                    <div className="flex gap-0.5">
                      {[...Array(5)].map((_, j) => (
                        <Star key={j} size={11} className={j < Math.floor(study.clinicRating) ? "text-amber-400 fill-amber-400" : "text-slate-200"} />
                      ))}
                    </div>
                    <span className="text-[9px] font-bold text-slate-400">{study.clinicRating}</span>
                  </div>

                  <h3 className="text-sm font-bold text-slate-800 mb-2 leading-snug group-hover:text-blue-600 transition-colors">
                    {study.title}
                  </h3>
                  <p className="text-xs text-slate-400 mb-4 line-clamp-2 leading-relaxed">{study.description}</p>

                  {/* Tags */}
                  <div className="flex flex-wrap gap-1.5 mb-4">
                    {study.tags.map(tag => (
                      <span key={tag} className="text-[8px] font-black text-blue-700 bg-blue-50 border border-blue-100 px-2.5 py-1 rounded-lg uppercase tracking-wider">
                        {tag}
                      </span>
                    ))}
                  </div>

                  {/* Footer */}
                  <div className="mt-auto flex items-center gap-3 text-[10px] font-bold text-slate-400 border-t border-slate-50 pt-4">
                    <span>{study.gender}, {study.patientAge}y</span>
                    <span className="flex items-center gap-1"><Calendar size={10} /> {study.timeframe}</span>
                    <span className="flex items-center gap-1 ml-auto text-emerald-600 bg-emerald-50 px-2 py-1 rounded-lg">
                      <BadgeCheck size={12} /> Verified
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* CTA Banner */}
          <div className="mt-20 neu-raised p-12 text-center relative overflow-hidden">
            <div className="absolute -right-20 -top-20 w-64 h-64 bg-blue-500/10 blur-[100px] rounded-full" />
            <div className="absolute -left-20 -bottom-20 w-64 h-64 bg-purple-500/10 blur-[100px] rounded-full" />
            <h3 className="text-3xl font-serif text-slate-900 mb-4 relative z-10">Ready to Transform Your Practice?</h3>
            <p className="text-slate-400 mb-8 max-w-lg mx-auto relative z-10">
              Sign in above to access AI-powered surgical simulation, patient management, and recovery tracking tools.
            </p>
            <button
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
              className="px-10 py-4 neu-button-primary rounded-2xl font-bold text-white text-sm relative z-10 hover:scale-105 transition-all"
            >
              Sign In to Get Started
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};

export default SurgeonLogin;
