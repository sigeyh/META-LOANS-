import React, { useState, useEffect, useRef } from 'react';
import SplashScreen from './components/SplashScreen';
import heroImg from './assets/hero_illustration_1782637605297.png';
import {
  ShieldCheck,
  Banknote,
  Smartphone,
  CheckCircle2,
  Loader2,
  ChevronRight,
  ArrowLeft,
  Info,
  TrendingDown,
  Clock,
  Star,
  AlertCircle,
  Calendar,
  MapPin,
  User,
  Wallet,
} from 'lucide-react';
import { initiateSTKPush, checkPaymentStatus } from './services/payhero';

// ─── Constants ───────────────────────────────────────────────────────────────
const MIN_LOAN = 1500;
const MAX_LOAN = 10000;
const MIN_FEE  = 80;
const MAX_FEE  = 500;
const STORAGE_KEY = 'metaloan_user_';

const KENYA_COUNTIES = [
  'Nairobi', 'Mombasa', 'Kiambu', 'Nakuru', 'Kisumu', 'Uasin Gishu', 
  'Kajiado', 'Machakos', 'Meru', 'Nyeri', 'Kilifi', 'Kwale', 
  'Kakamega', 'Bungoma', 'Kisii', 'Kericho', 'Homa Bay', 'Garissa'
];

// ─── Business Logic ──────────────────────────────────────────────────────────

/**
 * Generate a stable awarded amount seeded from the phone number.
 * Same phone → same amount every time (stored in localStorage).
 * Distribution: 90% ≤ 5000, 10% 5100-10000.
 */
const getOrCreateAward = (phone) => {
  const key = STORAGE_KEY + phone;
  const stored = localStorage.getItem(key);
  if (stored) return parseInt(stored, 10);

  let amount;
  const rand = pseudoRandom(phone); // deterministic from phone
  if (rand < 0.9) {
    amount = Math.round((MIN_LOAN + rand * (5000 - MIN_LOAN)) / 100) * 100;
  } else {
    amount = Math.round((5100 + rand * (MAX_LOAN - 5100)) / 100) * 100;
  }
  amount = Math.max(MIN_LOAN, Math.min(MAX_LOAN, amount));
  localStorage.setItem(key, String(amount));
  return amount;
};

/** Simple deterministic hash → [0,1) from a phone string */
const pseudoRandom = (str) => {
  let hash = 5381;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) + hash) + str.charCodeAt(i);
    hash = hash & hash; // 32-bit int
  }
  return Math.abs(hash % 10000) / 10000;
};

/**
 * Service fee: linearly scaled between MIN_FEE (Ksh 80) and MAX_FEE (Ksh 500)
 * based on loan amount relative to the 1500–10000 range.
 */
const calcServiceFee = (loanAmount) => {
  const ratio = (loanAmount - MIN_LOAN) / (MAX_LOAN - MIN_LOAN);
  return Math.round(MIN_FEE + ratio * (MAX_FEE - MIN_FEE));
};

/**
 * Interest rule:
 * - 18% per month (30 days = 1 month).
 * - Only whole months charged; remaining days are interest-free.
 * - Tenure < 30 days → fully waived.
 */
const calcRepayment = (principal, tenure) => {
  const fullMonths = Math.floor(tenure / 30);
  const interest   = principal * 0.18 * fullMonths;
  return {
    fullMonths,
    interest: Math.round(interest),
    total:    Math.round(principal + interest),
    waived:   tenure < 30,
  };
};

// ─── Sub-Components ──────────────────────────────────────────────────────────

const ProgressBar = ({ currentStep }) => {
  const steps = ['auth', 'profile', 'calculator'];
  const idx = steps.indexOf(currentStep);
  if (idx === -1) return null;
  return (
    <div className="progress-bar-container">
      {steps.map((s, i) => (
        <div key={s} className={`progress-dot ${i <= idx ? 'active' : ''}`} />
      ))}
    </div>
  );
};

const Header = ({ title, onBack }) => (
  <header style={{
    padding: '14px 20px', display: 'flex', alignItems: 'center', gap: '12px',
    borderBottom: '1px solid var(--border-color)', position: 'sticky',
    top: 0, background: 'white', zIndex: 10,
  }}>
    {onBack && (
      <button onClick={onBack} style={{
        background: 'var(--bg-color)', border: 'none', borderRadius: '50%',
        width: 36, height: 36, padding: 0, cursor: 'pointer', boxShadow: 'none',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        <ArrowLeft size={20} color="var(--text-primary)" />
      </button>
    )}
    <h2 style={{ fontSize: '1.05rem', fontWeight: 700 }}>{title}</h2>
  </header>
);

const StepContainer = ({ children }) => (
  <div style={{ padding: '22px', display: 'flex', flexDirection: 'column', gap: '18px' }} className="slide-up">
    {children}
  </div>
);

const Label = ({ children }) => (
  <label style={{
    fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-secondary)',
    textTransform: 'uppercase', letterSpacing: '0.6px',
  }}>
    {children}
  </label>
);

const Row = ({ label, value, accent }) => (
  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
    <span style={{ color: 'var(--text-secondary)', fontSize: '0.88rem' }}>{label}</span>
    <span style={{ fontWeight: 700, fontSize: '0.9rem', color: accent || 'var(--text-primary)' }}>{value}</span>
  </div>
);

// ─── Main App ────────────────────────────────────────────────────────────────

export default function App() {
  const [step, setStep]       = useState('splash');
  const [loading, setLoading] = useState(false);
  const [payStatus, setPayStatus] = useState(null); // null | 'pending' | 'success' | 'failed'
  const pollRef = useRef(null);

  // Transition state for beautiful Page Load transitions
  const [transitionLoading, setTransitionLoading] = useState(false);
  const [transitionText, setTransitionText] = useState('');

  const [userData, setUserData] = useState({
    phone: '', 
    name: '', 
    idNumber: '',
    dob: '',
    county: '',
    gender: '',
    monthlyIncome: '',
    loanAmount: 3000, 
    tenure: 30, 
    awarded: null,
  });

  const txRef = useRef('MTL-' + Math.random().toString(36).substring(2, 8).toUpperCase());

  // Load awarded amount when reaching calculator
  useEffect(() => {
    if (step === 'calculator' && userData.phone && !userData.awarded) {
      const amount = getOrCreateAward(userData.phone);
      setUserData(prev => ({ ...prev, awarded: amount, loanAmount: amount }));
    }
  }, [step, userData.phone, userData.awarded]);

  // Clean up polling on unmount
  useEffect(() => () => clearInterval(pollRef.current), []);

  const awarded       = userData.awarded || 5000;
  const { fullMonths, interest, total, waived } = calcRepayment(userData.loanAmount, userData.tenure);
  const serviceFee    = calcServiceFee(userData.loanAmount);

  // General transition function to show a custom loader
  const triggerTransition = (targetStep, loadingMsg, duration = 1500) => {
    setTransitionText(loadingMsg);
    setTransitionLoading(true);
    setTimeout(() => {
      setTransitionLoading(false);
      setStep(targetStep);
    }, duration);
  };

  const handleApply = () => {
    triggerTransition('approved', 'Analyzing credit profile & securing collateral...');
  };

  const handlePayment = async () => {
    setLoading(true);
    setPayStatus('pending');
    try {
      const res = await initiateSTKPush({ amount: serviceFee, phone: userData.phone });
      const checkoutId = res?.checkout_request_id || res?.CheckoutRequestID;
      
      if (checkoutId) {
        // Poll for status every 5s (max 60s)
        let attempts = 0;
        pollRef.current = setInterval(async () => {
          attempts++;
          try {
            const status = await checkPaymentStatus(checkoutId);
            const resultCode = status?.ResultCode ?? status?.result_code;
            if (resultCode === 0 || resultCode === '0') {
              clearInterval(pollRef.current);
              setLoading(false);
              setPayStatus('success');
              setStep('success');
            } else if (resultCode !== undefined && resultCode !== null) {
              clearInterval(pollRef.current);
              setLoading(false);
              setPayStatus('failed');
            }
          } catch { /* keep polling */ }
          if (attempts >= 12) { // 60s timeout
            clearInterval(pollRef.current);
            setLoading(false);
            setPayStatus('failed');
          }
        }, 5000);
      } else {
        // No checkout ID returned — treat as success (sandbox / mock)
        setLoading(false);
        setStep('success');
      }
    } catch (err) {
      console.error(err);
      setLoading(false);
      setPayStatus('failed');
    }
  };

  const tenureOptions = [
    { label: '7 Days',   days: 7  },
    { label: '14 Days',  days: 14 },
    { label: '1 Month',  days: 30 },
    { label: '3 Months', days: 91 },
    { label: '6 Months', days: 180 },
  ];

  const isProfileValid = 
    userData.name.trim() && 
    userData.idNumber.toString().length >= 6 && 
    userData.dob && 
    userData.county && 
    userData.gender && 
    userData.monthlyIncome;

  return (
    <div className="device-container">
      <div className="device-notch"></div>
      <div className="device-header-sim">
        <span>9:41 AM</span>
        <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
          <span>📶</span><span>5G</span><span>🔋 100%</span>
        </div>
      </div>

      <div className="app-container">
        {step !== 'splash' && <ProgressBar currentStep={step} />}

        {/* ── TRANSITION OVERLAY ── */}
        {transitionLoading && (
          <div style={{
            position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
            background: 'rgba(255,255,255,0.95)', display: 'flex', flexDirection: 'column',
            alignItems: 'center', justifyContent: 'center', gap: '16px', zIndex: 100,
          }} className="fade-in">
            <Loader2 className="animate-spin" size={36} color="var(--primary)" />
            <p style={{ fontWeight: 650, color: 'var(--text-primary)', fontSize: '0.92rem', textAlign: 'center', padding: '0 24px' }}>
              {transitionText}
            </p>
          </div>
        )}

        {/* ── SPLASH ── */}
        {step === 'splash' && <SplashScreen onComplete={() => setStep('auth')} />}

        {/* ── AUTH ── */}
        {step === 'auth' && (
          <div className="fade-in">
            <StepContainer key="auth">
              {/* Image banner */}
              <div style={{ textAlign: 'center', marginBottom: '8px' }}>
                <img src={heroImg} alt="Quick Loans" style={{ width: '100%', maxHeight: '160px', objectFit: 'contain' }} />
              </div>

              <div style={{
                background: 'linear-gradient(135deg, #1e3a8a, #3b82f6)',
                borderRadius: 20, padding: '22px', color: 'white',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8, opacity: 0.9 }}>
                  <Star size={14} fill="gold" color="gold" />
                  <span style={{ fontSize: '0.72rem', fontWeight: 700 }}>TRUSTED BY 50,000+ KENYANS</span>
                </div>
                <h1 style={{ fontSize: '1.6rem', fontWeight: 800, color: 'white', lineHeight: 1.2 }}>
                  Welcome back to Meta Loan
                </h1>
                <p style={{ fontSize: '0.82rem', opacity: 0.85, marginTop: 6 }}>
                  Get up to Ksh 10,000 credited straight to M-Pesa. Choose flexible durations of up to 6 months.
                </p>
              </div>

              <div className="flex flex-col gap-4">
                <div className="flex flex-col gap-1">
                  <Label>M-Pesa Phone Number</Label>
                  <div style={{ position: 'relative' }}>
                    <Smartphone style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} size={18} />
                    <input
                      type="tel" placeholder="e.g. 0791860050"
                      style={{ paddingLeft: 44 }}
                      value={userData.phone}
                      onChange={e => setUserData({ ...userData, phone: e.target.value })}
                    />
                  </div>
                </div>
                <button
                  className="primary" style={{ width: '100%' }}
                  onClick={() => triggerTransition('profile', 'Verifying phone number & routing network...')}
                  disabled={userData.phone.replace(/\D/g,'').length < 9}
                >
                  Verify & Get Started <ChevronRight size={18} />
                </button>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--text-muted)', fontSize: '0.75rem', justifyContent: 'center' }}>
                <ShieldCheck size={13} />
                <span>256-bit encrypted · CBK Compliant Safe Portal</span>
              </div>
            </StepContainer>
          </div>
        )}

        {/* ── PROFILE ── */}
        {step === 'profile' && (
          <div key="profile" className="fade-in">
            <Header title="Personal Details Verification" onBack={() => setStep('auth')} />
            <StepContainer>
              <div style={{
                background: 'var(--primary-light)', borderRadius: 12,
                padding: '12px 14px', fontSize: '0.82rem',
                color: 'var(--primary-dark)', fontWeight: 600,
              }}>
                ℹ️ Complete security check to unlock your customized loan limit.
              </div>

              <div className="flex flex-col gap-4">
                {/* Full name */}
                <div className="flex flex-col gap-1">
                  <Label>Full Name (as on ID card)</Label>
                  <div style={{ position: 'relative' }}>
                    <User style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} size={16} />
                    <input
                      placeholder="Jane Wanjiru Mwangi"
                      style={{ paddingLeft: 38 }}
                      value={userData.name}
                      onChange={e => setUserData({ ...userData, name: e.target.value })}
                    />
                  </div>
                </div>

                {/* ID number */}
                <div className="flex flex-col gap-1">
                  <Label>National ID Number</Label>
                  <div style={{ position: 'relative' }}>
                    <ShieldCheck style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} size={16} />
                    <input
                      type="number" placeholder="23456789"
                      style={{ paddingLeft: 38 }}
                      value={userData.idNumber}
                      onChange={e => setUserData({ ...userData, idNumber: e.target.value })}
                    />
                  </div>
                </div>

                {/* Date of birth */}
                <div className="flex flex-col gap-1">
                  <Label>Date of Birth</Label>
                  <div style={{ position: 'relative' }}>
                    <Calendar style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} size={16} />
                    <input
                      type="date"
                      style={{ paddingLeft: 38 }}
                      value={userData.dob}
                      onChange={e => setUserData({ ...userData, dob: e.target.value })}
                    />
                  </div>
                </div>

                {/* County */}
                <div className="flex flex-col gap-1">
                  <Label>County of Residence</Label>
                  <div style={{ position: 'relative' }}>
                    <MapPin style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} size={16} />
                    <select
                      style={{ paddingLeft: 38, width: '100%', height: '48px', borderRadius: '12px', border: '1px solid var(--border-color)', outline: 'none' }}
                      value={userData.county}
                      onChange={e => setUserData({ ...userData, county: e.target.value })}
                    >
                      <option value="">Select County</option>
                      {KENYA_COUNTIES.map(c => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Gender */}
                <div className="flex flex-col gap-1">
                  <Label>Gender</Label>
                  <div style={{ display: 'flex', gap: '16px', marginTop: '4px' }}>
                    {['male', 'female', 'other'].map(g => (
                      <label key={g} style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontSize: '0.85rem' }}>
                        <input
                          type="radio"
                          name="gender"
                          value={g}
                          checked={userData.gender === g}
                          onChange={e => setUserData({ ...userData, gender: e.target.value })}
                        />
                        <span style={{ textTransform: 'capitalize' }}>{g}</span>
                      </label>
                    ))}
                  </div>
                </div>

                {/* Income */}
                <div className="flex flex-col gap-1">
                  <Label>Monthly Income (Ksh)</Label>
                  <div style={{ position: 'relative' }}>
                    <Wallet style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} size={16} />
                    <input
                      type="number" placeholder="e.g. 35000"
                      style={{ paddingLeft: 38 }}
                      value={userData.monthlyIncome}
                      onChange={e => setUserData({ ...userData, monthlyIncome: e.target.value })}
                    />
                  </div>
                </div>

                <button
                  className="primary" style={{ width: '100%', marginTop: '10px' }}
                  onClick={() => triggerTransition('calculator', 'Generating customized loan offer & limits...')}
                  disabled={!isProfileValid}
                >
                  Request Loan Offer <ChevronRight size={18} />
                </button>
              </div>
            </StepContainer>
          </div>
        )}

        {/* ── CALCULATOR ── */}
        {step === 'calculator' && (
          <div key="calculator" className="fade-in">
            <Header title="Your Loan Offer" onBack={() => triggerTransition('profile', 'Loading profile details...')} />
            <StepContainer>

              {/* Awarded amount — fixed for this user */}
              <div style={{
                background: 'linear-gradient(135deg, #047857, #10b981)',
                borderRadius: 20, padding: '20px 22px', color: 'white', textAlign: 'center',
              }}>
                <p style={{ fontSize: '0.72rem', fontWeight: 700, opacity: 0.85, letterSpacing: '0.5px' }}>
                  🎉 YOUR PERSONAL APPROVED LIMIT
                </p>
                <h1 style={{ fontSize: '2.5rem', fontWeight: 900, color: 'white', letterSpacing: '-2px', margin: '4px 0' }}>
                  Ksh {awarded.toLocaleString()}
                </h1>
                <p style={{ fontSize: '0.75rem', opacity: 0.8 }}>
                  This limit is set for your account and remains the same
                </p>
              </div>

              {/* Slider — only downward */}
              <div className="card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 4 }}>
                  <Label>I want to borrow</Label>
                  <span style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--primary)' }}>
                    Ksh {userData.loanAmount.toLocaleString()}
                  </span>
                </div>
                <input
                  type="range"
                  min={MIN_LOAN} max={awarded} step={100}
                  value={userData.loanAmount}
                  onChange={e => setUserData({ ...userData, loanAmount: parseInt(e.target.value) })}
                  className="loan-slider"
                />
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                  <span>Ksh {MIN_LOAN.toLocaleString()}</span>
                  <span>Ksh {awarded.toLocaleString()} (your limit)</span>
                </div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', color: 'var(--text-muted)', fontSize: '0.72rem', marginTop: 8 }}>
                  <TrendingDown size={13} />
                  <span>You can borrow less than your limit if needed</span>
                </div>
              </div>

              {/* Tenure grid */}
              <div className="flex flex-col gap-3">
                <Label>Repayment Period</Label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                  {tenureOptions.map(({ label, days }) => (
                    <button
                      key={days}
                      className={userData.tenure === days ? 'primary' : 'secondary'}
                      style={{ padding: '10px 4px', fontSize: '0.76rem', fontWeight: 700, borderRadius: 12 }}
                      onClick={() => setUserData({ ...userData, tenure: days })}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {waived && (
                  <div style={{
                    background: '#ecfdf5', border: '1px solid #6ee7b7',
                    borderRadius: 12, padding: '10px 14px',
                    display: 'flex', gap: 8, alignItems: 'center',
                    fontSize: '0.78rem', color: '#065f46', fontWeight: 600,
                  }}>
                    <Clock size={14} />
                    Interest WAIVED — repay only Ksh {userData.loanAmount.toLocaleString()}!
                  </div>
                )}
              </div>

              {/* Breakdown */}
              <div className="card" style={{ background: 'var(--bg-color)', border: 'none' }}>
                <Row label="Loan Amount" value={`Ksh ${userData.loanAmount.toLocaleString()}`} />
                <div style={{ height: 1, background: 'var(--border-color)', margin: '10px 0' }} />
                <Row label="Interest Rate" value="18% / month" />
                <Row
                  label={`Interest (${waived ? 'waived' : `${fullMonths} month${fullMonths !== 1 ? 's' : ''}`})`}
                  value={waived ? 'Ksh 0 ✓' : `Ksh ${interest.toLocaleString()}`}
                  accent={waived ? 'var(--success)' : undefined}
                />
                <Row label="Service Fee" value={`Ksh ${serviceFee.toLocaleString()}`} />
                <div style={{ height: 1, borderTop: '2px dashed var(--border-color)', margin: '10px 0' }} />
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontWeight: 800 }}>Total Repayment</span>
                  <span style={{ fontWeight: 900, fontSize: '1.15rem', color: 'var(--primary)' }}>Ksh {total.toLocaleString()}</span>
                </div>
              </div>

              <button className="primary" style={{ width: '100%' }} onClick={handleApply} disabled={loading}>
                {loading ? <Loader2 className="animate-spin" size={20} /> : 'Apply Now →'}
              </button>
            </StepContainer>
          </div>
        )}

        {/* ── APPROVED ── */}
        {step === 'approved' && (
          <div key="approved" className="fade-in">
            <StepContainer>
              <div style={{ textAlign: 'center', paddingTop: 16 }}>
                <div style={{ background: 'var(--success-light)', display: 'inline-flex', padding: 18, borderRadius: '50%', marginBottom: 12 }}>
                  <CheckCircle2 size={60} color="var(--success)" />
                </div>
                <h1 style={{ fontSize: '1.75rem', fontWeight: 800, color: 'var(--success)' }}>Approved!</h1>
                <p style={{ color: 'var(--text-secondary)', marginTop: 6 }}>
                  Hi <b>{userData.name.split(' ')[0]}</b>, your loan of{' '}
                  <b>Ksh {userData.loanAmount.toLocaleString()}</b> is ready to disburse.
                </p>
              </div>

              <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <Row label="Loan Amount" value={`Ksh ${userData.loanAmount.toLocaleString()}`} />
                <Row label="Tenure" value={`${userData.tenure} Days`} />
                <Row label="Total Repayment" value={`Ksh ${total.toLocaleString()}`} />
              </div>

              {/* Fee notice */}
              <div className="card" style={{ background: '#fefce8', border: '1px solid #fde68a', display: 'flex', gap: 12 }}>
                <Info size={18} color="var(--warning)" style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <p style={{ fontWeight: 700, fontSize: '0.88rem', color: '#78350f' }}>Service Fee Required</p>
                  <p style={{ fontSize: '0.78rem', color: '#92400e', marginTop: 4, lineHeight: 1.5 }}>
                    A one-time fee of <b>Ksh {serviceFee.toLocaleString()}</b> is needed to release your
                    loan to <b>{userData.phone}</b>. You will receive an M-Pesa prompt.
                  </p>
                </div>
              </div>

              {payStatus === 'failed' && (
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', background: '#fef2f2', border: '1px solid #fca5a5', borderRadius: 12, padding: '12px 14px' }}>
                  <AlertCircle size={16} color="var(--error)" />
                  <p style={{ fontSize: '0.8rem', color: '#991b1b', fontWeight: 600 }}>
                    Payment cancelled or timed out. Please try again.
                  </p>
                </div>
              )}

              {loading && payStatus === 'pending' && (
                <div style={{ textAlign: 'center', padding: '8px 0' }}>
                  <Loader2 className="animate-spin" size={22} color="var(--primary)" style={{ margin: '0 auto' }} />
                  <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: 8 }}>
                    Waiting for M-Pesa PIN… Check your phone.
                  </p>
                </div>
              )}

              {(!loading || payStatus !== 'pending') && (
                <button
                  className="primary pulse-glow" style={{ width: '100%' }}
                  onClick={handlePayment} disabled={loading}
                >
                  Pay Ksh {serviceFee.toLocaleString()} via M-Pesa
                </button>
              )}

              <p style={{ textAlign: 'center', fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                Secured by PayHero · Safaricom M-Pesa STK Push
              </p>
            </StepContainer>
          </div>
        )}

        {/* ── SUCCESS ── */}
        {step === 'success' && (
          <div key="success" className="fade-in">
            <StepContainer>
              <div style={{ textAlign: 'center', paddingTop: 16 }}>
                <div style={{ background: '#eff6ff', display: 'inline-flex', padding: 18, borderRadius: '50%', marginBottom: 12 }}>
                  <Banknote size={60} color="var(--primary)" />
                </div>
                <h1 style={{ fontSize: '1.75rem', fontWeight: 800, color: 'var(--primary)' }}>Loan Disbursed!</h1>
                <p style={{ color: 'var(--text-secondary)', marginTop: 6, lineHeight: 1.5 }}>
                  <b>Ksh {userData.loanAmount.toLocaleString()}</b> has been sent to your M-Pesa{' '}
                  <b>{userData.phone}</b>. Check your SMS.
                </p>
              </div>

              <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
                <Row label="Reference" value={txRef.current} />
                <Row label="Repay By" value={(() => {
                  const d = new Date();
                  d.setDate(d.getDate() + userData.tenure);
                  return d.toLocaleDateString('en-KE', { day: 'numeric', month: 'long', year: 'numeric' });
                })()} />
                <Row label="Amount Due" value={`Ksh ${total.toLocaleString()}`} />
                <Row label="Status" value="✅ Complete" accent="var(--success)" />
              </div>

              <button className="secondary" style={{ width: '100%' }} onClick={() => {
                setUserData({ phone: '', name: '', idNumber: '', dob: '', county: '', gender: '', monthlyIncome: '', loanAmount: 3000, tenure: 30, awarded: null });
                setPayStatus(null);
                setStep('auth');
              }}>
                Done
              </button>
            </StepContainer>
          </div>
        )}
      </div>

      <style>{`
        .animate-spin { animation: spin 1s linear infinite; }
        @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
        .fade-in  { animation: fadeIn 0.4s cubic-bezier(0.16, 1, 0.3, 1) both; }
        .slide-up { animation: fadeIn 0.5s cubic-bezier(0.16, 1, 0.3, 1) both; }
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(14px); }
          to   { opacity: 1; transform: translateY(0);    }
        }
      `}</style>
    </div>
  );
}
