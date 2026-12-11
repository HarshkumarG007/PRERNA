import React, { useState, useEffect, lazy, Suspense } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowRight, LogIn, ChevronDown, Star, Heart, Brain } from 'lucide-react';
import { AuthModal } from './AuthModal';
import { PrernaLogo, PrernaEmblem } from '../common/PrernaLogo';
import { InstallPwaPill } from '../common/InstallPwaPill';

const AtmaJnanaOriginModal = lazy(() => import('../common/AtmaJnanaOriginModal').then(m => ({ default: m.AtmaJnanaOriginModal })));
import { useAppStore } from '../../store';

interface WelcomeScreenProps {
  onAuthenticated: (userId: string) => void;
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({ onAuthenticated }) => {
  const [showAuth, setShowAuth] = useState(false);
  const [showAtmaModal, setShowAtmaModal] = useState(false);
  const [authMode, setAuthMode] = useState<'signup' | 'login'>('signup');
  const [authLoginMode, setAuthLoginMode] = useState<'pin' | 'full'>('full');
  const [mousePosition, setMousePosition] = useState({ x: 0, y: 0 });

  // Parallax effect for background
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      setMousePosition({
        x: (e.clientX / window.innerWidth - 0.5) * 20,
        y: (e.clientY / window.innerHeight - 0.5) * 20,
      });
    };
    window.addEventListener('mousemove', handleMouseMove);
    return () => window.removeEventListener('mousemove', handleMouseMove);
  }, []);

  const openSignup = () => {
    setAuthMode('signup');
    setShowAuth(true);
  };

  const openFullLogin = () => {
    setAuthMode('login');
    setAuthLoginMode('full');
    setShowAuth(true);
  };

  const openPinLogin = () => {
    setAuthMode('login');
    setAuthLoginMode('pin');
    setShowAuth(true);
  };

  const handleQuickExplorer = async (role: 'teen' | 'adult' | 'parent' | 'educator') => {
    try {
      const userId = await useAppStore.getState().loginDemo(role);
      onAuthenticated(userId);
    } catch (e) {
      console.error('Quick explorer error:', e);
    }
  };

  return (
    <div className="relative min-h-screen overflow-hidden bg-slate-950">
      {/* Animated Background Layers */}
      <BackgroundEffects mousePosition={mousePosition} />
      
      {/* Content */}
      <div className="relative z-10 min-h-screen flex flex-col">
        {/* Top Bar */}
        <motion.nav
          initial={{ y: -50, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ duration: 0.8, ease: 'easeOut' }}
          className="flex items-center justify-between px-6 py-6 md:px-12"
        >
          <PrernaLogo variant="compact" size="md" animate={true} />
          
          <div className="flex items-center gap-2 sm:gap-3">
            <InstallPwaPill />
            <button
              onClick={openFullLogin}
              className="flex items-center gap-2 px-4 py-2 sm:px-5 sm:py-2.5 text-xs sm:text-sm font-bold text-white/70 hover:text-white transition-colors rounded-full hover:bg-white/5 cursor-pointer"
            >
              <LogIn size={16} />
              Sign In
            </button>
          </div>
        </motion.nav>

        {/* Main Content */}
        <div className="flex-1 flex items-center justify-center px-6 md:px-12">
          <div className="max-w-6xl w-full grid lg:grid-cols-2 gap-12 items-center">
            {/* Left: Text Content */}
            <motion.div
              initial={{ opacity: 0, x: -50 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 1, delay: 0.2 }}
              className="space-y-8"
            >
              {/* Badge */}
              <motion.div
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                transition={{ delay: 0.5, type: 'spring' }}
                className="inline-flex items-center gap-3 px-4 py-2 rounded-full bg-white/5 border border-white/10 backdrop-blur-sm"
              >
                <span className="flex h-2.5 w-2.5 relative">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
                </span>
                <span className="text-sm font-medium text-white/80">Trusted by 10,000+ Indian teens</span>
              </motion.div>

              {/* Headline */}
              <div className="space-y-4">
                <h1 className="text-5xl md:text-7xl font-black leading-tight">
                  <span className="text-white block mb-2">Discover</span>
                  <span className="bg-gradient-to-r from-violet-400 via-fuchsia-400 to-pink-400 bg-clip-text text-transparent">
                    Your True Self
                  </span>
                </h1>
                <p className="text-xl text-white/60 leading-relaxed max-w-lg font-medium">
                  PRERNA combines AI, psychology, and play to reveal your unique strengths, 
                  guide your future, and help you become who you're meant to be.
                </p>
              </div>

              {/* CTA Buttons */}
              <div className="flex flex-col sm:flex-row gap-4 pt-4">
                <motion.button
                  onClick={openSignup}
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  className="group relative px-8 py-4 bg-gradient-to-r from-violet-600 to-fuchsia-600 rounded-2xl font-bold text-white shadow-2xl shadow-violet-500/25 overflow-hidden text-lg"
                >
                  <div className="absolute inset-0 bg-gradient-to-r from-violet-400 to-fuchsia-400 opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
                  <span className="relative flex items-center justify-center gap-3">
                    Begin Your Journey
                    <ArrowRight size={22} className="group-hover:translate-x-1 transition-transform" />
                  </span>
                </motion.button>

                <motion.button
                  onClick={openPinLogin}
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  className="px-8 py-4 rounded-2xl font-bold text-white/80 border border-white/10 hover:bg-white/10 hover:border-white/30 transition-all backdrop-blur-sm text-lg"
                >
                  I have a PIN
                </motion.button>
              </div>

              {/* ⚡ Instant 1-Click Explorer Mode */}
              <motion.div
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.5 }}
                className="p-4 rounded-2xl bg-gradient-to-br from-violet-950/60 via-slate-900/80 to-slate-950 border border-violet-500/30 backdrop-blur-md shadow-xl max-w-lg"
              >
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <span className="flex h-2 w-2 rounded-full bg-amber-400 animate-pulse" />
                    <span className="text-xs font-black uppercase tracking-wider text-amber-300">
                      ⚡ Instant 1-Click Explorer Mode
                    </span>
                  </div>
                  <span className="text-[10px] text-white/50 font-medium">Instant Demo • Zero Setup</span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <button
                    type="button"
                    onClick={() => handleQuickExplorer('teen')}
                    className="p-2.5 rounded-xl bg-violet-600/20 hover:bg-violet-600/35 border border-violet-500/30 hover:border-violet-400 transition-all text-left group cursor-pointer"
                  >
                    <div className="text-base mb-1">🌟</div>
                    <div className="text-xs font-bold text-white group-hover:text-violet-300">Aarav</div>
                    <div className="text-[10px] text-white/50">Teen (16)</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleQuickExplorer('adult')}
                    className="p-2.5 rounded-xl bg-rose-600/20 hover:bg-rose-600/35 border border-rose-500/30 hover:border-rose-400 transition-all text-left group cursor-pointer"
                  >
                    <div className="text-base mb-1">👤</div>
                    <div className="text-xs font-bold text-white group-hover:text-rose-300">Priya</div>
                    <div className="text-[10px] text-white/50">Adult • Vitality</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleQuickExplorer('parent')}
                    className="p-2.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/30 hover:border-emerald-400 transition-all text-left group cursor-pointer"
                  >
                    <div className="text-base mb-1">👨‍👩‍👧</div>
                    <div className="text-xs font-bold text-white group-hover:text-emerald-300">Rajesh</div>
                    <div className="text-[10px] text-white/50">Parent Hub</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleQuickExplorer('educator')}
                    className="p-2.5 rounded-xl bg-amber-600/20 hover:bg-amber-600/35 border border-amber-500/30 hover:border-amber-400 transition-all text-left group cursor-pointer"
                  >
                    <div className="text-base mb-1">🎓</div>
                    <div className="text-xs font-bold text-white group-hover:text-amber-300">Meenakshi</div>
                    <div className="text-[10px] text-white/50">School Dash</div>
                  </button>
                </div>
              </motion.div>

              {/* Trust Indicators */}
              <div className="flex items-center gap-6 pt-6">
                <div className="flex items-center gap-3 text-white/50 text-sm font-medium">
                  <div className="flex -space-x-3">
                    {['bg-violet-400', 'bg-fuchsia-400', 'bg-pink-400', 'bg-emerald-400'].map((color, i) => (
                      <div
                        key={i}
                        className={`w-8 h-8 rounded-full ${color} border-2 border-slate-950 opacity-80`}
                      />
                    ))}
                  </div>
                  <span>Join the community</span>
                </div>
                <div className="h-8 w-px bg-white/10" />
                <div className="flex items-center gap-2 text-white/50 text-sm font-medium">
                  <ShieldCheck />
                  <span>100% Private & Secure</span>
                </div>
              </div>

              {/* Atma-Jnana Foundational Creed Banner */}
              <motion.div
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.7 }}
                onClick={() => setShowAtmaModal(true)}
                className="cursor-pointer p-4 rounded-2xl bg-gradient-to-r from-amber-500/10 via-slate-900/80 to-indigo-950/80 border border-amber-400/25 hover:border-amber-400/50 transition-all flex items-center gap-3.5 group max-w-lg shadow-lg"
              >
                <div className="w-10 h-10 rounded-xl bg-amber-400/20 border border-amber-400/30 flex items-center justify-center text-lg flex-shrink-0 group-hover:scale-105 transition-transform shadow-sm">
                  🪷
                </div>
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-black uppercase tracking-wider text-amber-300">
                      The Soul of PRERNA • संत कबीर दास
                    </span>
                    <span className="text-[10px] text-amber-400 font-bold group-hover:translate-x-0.5 transition-transform">Read Origin →</span>
                  </div>
                  <p className="text-white/80 font-serif text-xs italic mt-0.5 leading-snug">
                    "जैसे मृगा नाभि कस्तूरी, वन-वन फिरत उदासी... सोई हंस तेरे घट माहि!"
                  </p>
                  <p className="text-amber-200/90 text-[11px] font-semibold mt-0.5">
                    Creed: <em>Self Realisation is God's Realisation</em>
                  </p>
                </div>
              </motion.div>
            </motion.div>

            {/* Right: Visual Showcase */}
            <motion.div
              initial={{ opacity: 0, x: 50 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 1, delay: 0.4 }}
              className="relative hidden lg:block"
            >
              <div className="relative w-full aspect-square">
                {/* Floating Cards */}
                <FloatingCard
                  delay={0.6}
                  position={{ top: '15%', left: '10%' }}
                  icon={<Brain className="text-violet-400" size={28} />}
                  title="Know Your Mind"
                  subtitle="Personality insights"
                  color="from-violet-500/20 to-purple-500/20"
                />
                
                <FloatingCard
                  delay={0.8}
                  position={{ top: '45%', right: '5%' }}
                  icon={<Heart className="text-pink-400" size={28} />}
                  title="Emotional Wellness"
                  subtitle="Mental health tracking"
                  color="from-pink-500/20 to-rose-500/20"
                />
                
                <FloatingCard
                  delay={1}
                  position={{ bottom: '15%', left: '20%' }}
                  icon={<Star className="text-amber-400" size={28} />}
                  title="Career Path"
                  subtitle="Personalized guidance"
                  color="from-amber-500/20 to-orange-500/20"
                />

                {/* Central PRERNA Emblem Sanctuary Orbit */}
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <div className="w-[420px] h-[420px] rounded-full bg-gradient-to-r from-violet-600/20 via-fuchsia-600/15 to-rose-600/20 blur-3xl animate-pulse" />
                  <div className="relative z-0 p-8 rounded-full border border-white/10 bg-slate-900/40 backdrop-blur-md shadow-2xl shadow-purple-500/10">
                    <PrernaEmblem size={170} animate={true} />
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        </div>

        {/* Bottom Scroll Indicator */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 1.5 }}
          className="absolute bottom-8 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2 text-white/30"
        >
          <span className="text-xs uppercase font-bold tracking-widest">Explore</span>
          <motion.div
            animate={{ y: [0, 8, 0] }}
            transition={{ repeat: Infinity, duration: 1.5 }}
          >
            <ChevronDown size={20} />
          </motion.div>
        </motion.div>
      </div>

      {/* Auth Modal */}
      <AnimatePresence>
        {showAuth && (
          <AuthModal
            mode={authMode}
            initialLoginMode={authLoginMode}
            onClose={() => setShowAuth(false)}
            onSuccess={(userId) => {
              setShowAuth(false);
              onAuthenticated(userId);
            }}
          />
        )}
      </AnimatePresence>

      {/* Atma-Jnana Philosophy & Origin Modal */}
      {showAtmaModal && (
        <Suspense fallback={null}>
          <AtmaJnanaOriginModal
            isOpen={showAtmaModal}
            onClose={() => setShowAtmaModal(false)}
          />
        </Suspense>
      )}
    </div>
  );
};

// Background Effects Component
const BackgroundEffects: React.FC<{ mousePosition: { x: number; y: number } }> = ({ 
  mousePosition 
}) => {
  return (
    <>
      {/* Gradient Orbs */}
      <div 
        className="absolute top-0 left-0 w-[800px] h-[800px] rounded-full opacity-30 blur-[120px] pointer-events-none"
        style={{
          background: 'radial-gradient(circle, rgba(139, 92, 246, 0.4) 0%, transparent 70%)',
          transform: `translate(${mousePosition.x}px, ${mousePosition.y}px)`,
          transition: 'transform 0.3s ease-out',
        }}
      />
      <div 
        className="absolute bottom-0 right-0 w-[600px] h-[600px] rounded-full opacity-20 blur-[100px] pointer-events-none"
        style={{
          background: 'radial-gradient(circle, rgba(236, 72, 153, 0.4) 0%, transparent 70%)',
          transform: `translate(${-mousePosition.x}px, ${-mousePosition.y}px)`,
          transition: 'transform 0.3s ease-out',
        }}
      />

      {/* Grid Pattern */}
      <div 
        className="absolute inset-0 opacity-[0.03] pointer-events-none"
        style={{
          backgroundImage: `linear-gradient(rgba(255,255,255,0.1) 1px, transparent 1px),
                           linear-gradient(90deg, rgba(255,255,255,0.1) 1px, transparent 1px)`,
          backgroundSize: '50px 50px',
        }}
      />

      {/* Particle Field */}
      <ParticleField />
    </>
  );
};

// Floating Card Component
const FloatingCard: React.FC<{
  delay: number;
  position: { top?: string; left?: string; right?: string; bottom?: string };
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  color: string;
}> = ({ delay, position, icon, title, subtitle, color }) => (
  <motion.div
    initial={{ opacity: 0, y: 20 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ delay, duration: 0.6 }}
    style={position}
    className="absolute z-10"
  >
    <motion.div
      animate={{ y: [0, -15, 0] }}
      transition={{ repeat: Infinity, duration: 5, delay: delay * 0.5, ease: "easeInOut" }}
      className={`p-5 rounded-3xl bg-gradient-to-br ${color} backdrop-blur-xl border border-white/10 shadow-2xl`}
    >
      <div className="flex items-center gap-4">
        <div className="w-12 h-12 rounded-2xl bg-white/10 flex items-center justify-center">
          {icon}
        </div>
        <div>
          <h4 className="text-white font-bold text-lg mb-0.5">{title}</h4>
          <p className="text-white/60 text-sm font-medium">{subtitle}</p>
        </div>
      </div>
    </motion.div>
  </motion.div>
);

// Particle Field Animation
const ParticleField: React.FC = () => {
  const particles = Array.from({ length: 40 }, (_, i) => ({
    id: i,
    x: Math.random() * 100,
    y: Math.random() * 100,
    size: Math.random() * 3 + 1,
    duration: Math.random() * 20 + 10,
    delay: Math.random() * 5,
  }));

  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none">
      {particles.map((particle) => (
        <motion.div
          key={particle.id}
          className="absolute rounded-full bg-white"
          style={{
            left: `${particle.x}%`,
            top: `${particle.y}%`,
            width: particle.size,
            height: particle.size,
            opacity: 0.15,
          }}
          animate={{
            y: [0, -200, 0],
            opacity: [0.15, 0.4, 0.15],
          }}
          transition={{
            duration: particle.duration,
            repeat: Infinity,
            delay: particle.delay,
            ease: 'linear',
          }}
        />
      ))}
    </div>
  );
};

const ShieldCheck: React.FC = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="text-emerald-400">
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    <path d="M9 12l2 2 4-4" />
  </svg>
);
