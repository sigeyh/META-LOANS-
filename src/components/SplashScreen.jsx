import React, { useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import heroImg from '../assets/hero_illustration_1782637605297.png'; // generated hero illustration

const SplashScreen = ({ onComplete }) => {
  useEffect(() => {
    const timer = setTimeout(onComplete, 3000);
    return () => clearTimeout(timer);
  }, [onComplete]);

  return (
    <div className="fade-in" style={{
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      height: '100%', background: 'linear-gradient(160deg, #1e3a8a, #2563eb, #3b82f6)', padding: '32px', gap: '20px',
    }}>
      <img src={heroImg} alt="Welcome" style={{ width: '180px', height: '180px', objectFit: 'contain' }} />
      <h1 style={{ color: 'white', fontSize: '2.2rem', fontWeight: 800, margin: 0 }}>
        Welcome to Meta Loan
      </h1>
      <p style={{ color: 'rgba(255,255,255,0.85)', fontSize: '1rem', textAlign: 'center', maxWidth: '260px' }}>
        Get instant credit, flexible repayment, and secure M‑Pesa disbursement. Your financial freedom starts here.
      </p>
      <Loader2 className="animate-spin" size={28} color="rgba(255,255,255,0.7)" />
    </div>
  );
};

export default SplashScreen;
