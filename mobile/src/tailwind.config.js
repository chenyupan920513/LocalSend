const path = require('path');

/** @type {import('tailwindcss').Config} */
module.exports = {
  presets: [require('nativewind/preset')],
  content: [
    path.join(__dirname, '**/*.{ts,tsx}'),
    path.join(__dirname, '..', 'App.tsx'),
  ],
  theme: {
    extend: {
      colors: {
        // Brand colors
        brand: {
          50: '#EEF2FF',
          100: '#E0E7FF',
          200: '#C7D2FE',
          300: '#A5B4FC',
          400: '#818CF8',
          500: '#6366F1',
          600: '#4F46E5',
          700: '#4338CA',
          800: '#3730A3',
          900: '#312E81',
        },
        // Accent colors
        accent: {
          50: '#F5F3FF',
          100: '#EDE9FE',
          200: '#DDD6FE',
          300: '#C4B5FD',
          400: '#A78BFA',
          500: '#8B5CF6',
          600: '#7C3AED',
          700: '#6D28D9',
          800: '#5B21B6',
          900: '#4C1D95',
        },
        // Status colors
        success: {
          DEFAULT: '#10B981',
          light: '#34D399',
          dark: '#059669',
        },
        error: {
          DEFAULT: '#EF4444',
          light: '#F87171',
          dark: '#DC2626',
        },
        warning: {
          DEFAULT: '#F59E0B',
          light: '#FBBF24',
          dark: '#D97706',
        },
        // Light mode colors
        light: {
          text: {
            primary: '#1C1917',
            secondary: '#78716C',
            muted: '#9CA3AF',
          },
          background: {
            root: '#FAFAFA',
            default: '#FFFFFF',
            tertiary: '#F9FAFB',
          },
          border: {
            DEFAULT: '#E5E7EB',
            light: '#F3F4F6',
          },
        },
        // Dark mode colors
        dark: {
          text: {
            primary: '#FAFAF9',
            secondary: '#A8A29E',
            muted: '#6F767E',
          },
          background: {
            root: '#09090B',
            default: '#1C1C1E',
            tertiary: '#1F1F22',
          },
          border: {
            DEFAULT: '#3F3F46',
            light: '#27272A',
          },
        },
      },
      spacing: {
        '2xs': '4px',
        'xs': '8px',
        'sm': '12px',
        'md': '16px',
        'lg': '20px',
        'xl': '24px',
        '2xl': '32px',
        '3xl': '40px',
        '4xl': '48px',
        '5xl': '64px',
      },
      borderRadius: {
        'xs': '4px',
        'sm': '8px',
        'md': '12px',
        'lg': '16px',
        'xl': '20px',
        '2xl': '24px',
        '3xl': '28px',
        'full': '9999px',
      },
      fontSize: {
        'display': ['112px', { lineHeight: '112px', fontWeight: '200', letterSpacing: '-4px' }],
        'display-lg': ['112px', { lineHeight: '112px', fontWeight: '200', letterSpacing: '-2px' }],
        'display-md': ['48px', { lineHeight: '56px', fontWeight: '200' }],
        'h1': ['32px', { lineHeight: '40px', fontWeight: '700' }],
        'h2': ['28px', { lineHeight: '36px', fontWeight: '700' }],
        'h3': ['24px', { lineHeight: '32px', fontWeight: '300' }],
        'h4': ['20px', { lineHeight: '28px', fontWeight: '600' }],
        'title': ['18px', { lineHeight: '24px', fontWeight: '700' }],
        'body': ['16px', { lineHeight: '24px', fontWeight: '400' }],
        'body-md': ['16px', { lineHeight: '24px', fontWeight: '500' }],
        'small': ['14px', { lineHeight: '20px', fontWeight: '400' }],
        'small-md': ['14px', { lineHeight: '20px', fontWeight: '500' }],
        'caption': ['12px', { lineHeight: '16px', fontWeight: '400' }],
        'caption-md': ['12px', { lineHeight: '16px', fontWeight: '500' }],
        'label': ['14px', { lineHeight: '20px', fontWeight: '500', letterSpacing: '2px' }],
        'label-sm': ['12px', { lineHeight: '16px', fontWeight: '500', letterSpacing: '1px' }],
        'stat': ['30px', { lineHeight: '36px', fontWeight: '300' }],
        'tiny': ['10px', { lineHeight: '14px', fontWeight: '400' }],
      },
    },
  },
  plugins: [],
};
