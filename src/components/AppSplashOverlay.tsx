import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';

export default function AppSplashOverlay() {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(false), 1400);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ opacity: 1 }}
          exit={{ opacity: 0, scale: 1.04 }}
          transition={{ duration: 0.35, ease: 'easeOut' }}
          onClick={() => setVisible(false)}
          className="fixed inset-0 z-[90] flex flex-col items-center justify-center bg-[#060913] px-6 select-none cursor-pointer"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute w-72 h-72 rounded-full bg-[#a3e635]/20 blur-3xl"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.78, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ type: 'spring', stiffness: 260, damping: 20 }}
            className="relative z-10 flex flex-col items-center gap-4 text-center"
          >
            <motion.div
              animate={{ rotate: [0, -4, 4, 0] }}
              transition={{ duration: 0.8, delay: 0.2, ease: 'easeInOut' }}
              className="w-20 h-20 rounded-3xl bg-gradient-to-br from-[#13261a] to-[#0b1322] border border-[#a3e635]/40 p-3 shadow-[0_0_40px_rgba(163,230,53,0.25)] grid place-items-center"
            >
              <img
                src="/logo.png"
                alt="KhelaLive"
                className="w-full h-full object-contain rounded-xl"
              />
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.18, duration: 0.35 }}
              className="space-y-1"
            >
              <div className="font-bangla-display text-3xl sm:text-4xl font-extrabold tracking-wide text-white">
                Khela<span className="text-[#a3e635]">Live</span>
              </div>
              <div className="text-xs text-[#8d97c4]">
                লাইভ স্কোরবোর্ড · নকআউট ব্র্যাকেট ও পয়েন্ট টেবিল
              </div>
            </motion.div>

            <div className="w-40 h-1 rounded-full bg-white/10 overflow-hidden mt-2">
              <motion.div
                initial={{ width: '0%' }}
                animate={{ width: '100%' }}
                transition={{ duration: 1.15, ease: 'easeInOut' }}
                className="h-full rounded-full bg-gradient-to-r from-[#a3e635] to-[#22d3ee]"
              />
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
