import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Box } from 'lucide-react';

const EASE_OUT = [0.16, 1, 0.3, 1] as const;

const ProjectLoadingScreen: React.FC<{ message?: string }> = ({ message = 'Cargando proyecto...' }) => {
  return (
    <div className="relative flex flex-col items-center justify-center h-screen bg-[#090a0f] text-gray-100 overflow-hidden select-none">
      <div className="absolute inset-0 pointer-events-none studio-surface-grid opacity-45" />
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(520px circle at 50% 46%, rgba(99, 102, 241, 0.14), transparent 70%)',
        }}
      />

      <motion.div
        initial={{ opacity: 0, scale: 0.94, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.45, ease: EASE_OUT }}
        className="relative z-10 flex flex-col items-center gap-6 px-6 text-center"
      >
        <div className="relative flex items-center justify-center">
          <motion.div
            animate={{ rotate: 360 }}
            transition={{ repeat: Infinity, duration: 3.2, ease: 'linear' }}
            className="w-20 h-20 rounded-2xl border border-indigo-400/25 border-t-indigo-400/80"
          />
          <div className="absolute w-14 h-14 rounded-xl bg-gradient-to-br from-indigo-500 to-indigo-700 flex items-center justify-center shadow-[0_12px_36px_-10px_rgba(99,102,241,0.55)] ring-1 ring-white/15">
            <Box size={28} className="text-white" strokeWidth={2.1} />
          </div>
        </div>

        <div className="flex flex-col items-center gap-3">
          <AnimatePresence mode="wait">
            <motion.p
              key={message}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.25, ease: EASE_OUT }}
              className="font-display text-lg font-semibold text-white tracking-tight"
            >
              {message}
            </motion.p>
          </AnimatePresence>

          <div className="w-48 h-1 bg-white/[0.08] rounded-full overflow-hidden relative">
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: '200%' }}
              transition={{ repeat: Infinity, duration: 1.35, ease: [0.4, 0, 0.2, 1] }}
              className="h-full w-1/2 rounded-full bg-gradient-to-r from-transparent via-indigo-400 to-emerald-400"
            />
          </div>
        </div>
      </motion.div>
    </div>
  );
};

export default ProjectLoadingScreen;
