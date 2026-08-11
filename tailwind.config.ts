import type { Config } from 'tailwindcss';

const config: Config = {
  content: [
    './src/pages/**/*.{ts,tsx}',
    './src/components/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-plex-sans)', 'ui-sans-serif', 'system-ui'],
        mono: ['var(--font-plex-mono)', 'ui-monospace', 'SFMono-Regular'],
      },
      colors: {
        // Accents used for status pills / progress.
        accent: {
          ok: '#34d399',     // emerald-400
          warn: '#fbbf24',   // amber-400
          fail: '#fb7185',   // rose-400
        },
      },
      keyframes: {
        'fade-in': { '0%': { opacity: '0', transform: 'translateY(4px)' }, '100%': { opacity: '1', transform: 'translateY(0)' } },
        'slide-in': { '0%': { opacity: '0', transform: 'translateY(-6px)' }, '100%': { opacity: '1', transform: 'translateY(0)' } },
        'stripe': { '0%': { backgroundPosition: '0 0' }, '100%': { backgroundPosition: '32px 0' } },
      },
      animation: {
        'fade-in': 'fade-in 250ms ease-out both',
        'slide-in': 'slide-in 300ms ease-out both',
        'stripe': 'stripe 1.2s linear infinite',
      },
    },
  },
  plugins: [],
};

export default config;
