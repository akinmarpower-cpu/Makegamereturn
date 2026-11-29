import React from 'react';
import { motion } from 'motion/react';
import { Box } from 'lucide-react';

const EASE_OUT = [0.16, 1, 0.3, 1] as const;

const SplashScreen: React.FC = () => {
  return (
    <div className="relative flex flex-col items-center justify-center h-screen bg-[#090a0f] text-gray-100 overflow-hidden select-none">
      {/* Subtle Pure-CSS Architectural Backdrop */}
      <div className="absolute inset-0 pointer-events-none studio-surface-grid opacity-50" />
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(620px circle at 50% 44%, rgba(99, 102, 241, 0.14), rgba(16, 185, 129, 0.04) 45%, transparent 72%)',
        }}
      />

      <motion.div
        initial={{ opacity: 0, y: 14, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.65, ease: EASE_OUT }}
        className="relative z-10 flex flex-col items-center px-6 text-center"
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.85, rotate: -6 }}
          animate={{ opacity: 1, scale: 1, rotate: 0 }}
          transition={{ duration: 0.7, delay: 0.08, ease: EASE_OUT }}
          className="relative mb-8 w-20 h-20 rounded-2xl bg-gradient-to-br from-indigo-500 to-indigo-700 flex items-center justify-center shadow-[0_20px_60px_-15px_rgba(99,102,241,0.55)] ring-1 ring-white/20"
        >
          <Box size={38} className="text-white" strokeWidth={2.1} />
        </motion.div>

        <motion.h1
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55, delay: 0.18, ease: EASE_OUT }}
          className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-white"
        >
          Return Game Engine
        </motion.h1>

        <motion.p
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55, delay: 0.26, ease: EASE_OUT }}
          className="mt-2 text-xs font-medium text-indigo-300/80 tracking-[0.26em] uppercase"
        >
          Estudio de Creación 2D y 3D
        </motion.p>

        {/* Smooth Compositor-Only Progress Track */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.5, delay: 0.34 }}
          className="mt-12 flex flex-col items-center gap-3"
        >
          <div className="w-56 h-1 bg-white/[0.07] rounded-full overflow-hidden relative">
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: '200%' }}
              transition={{ repeat: Infinity, duration: 1.5, ease: [0.4, 0, 0.2, 1] }}
              className="h-full w-1/2 rounded-full bg-gradient-to-r from-transparent via-indigo-400 to-cyan-400"
            />
          </div>
          <span className="text-[11px] font-medium text-gray-400 tracking-wide">
            Preparando entorno de trabajo...
          </span>
        </motion.div>
      </motion.div>

      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.6, delay: 0.4 }}
        className="absolute bottom-8 text-[11px] text-gray-600 tracking-wide"
      >
        Return Game Engine
      </motion.div>
    </div>
  );
};

export default SplashScreen;
