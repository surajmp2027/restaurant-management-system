/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#18332f',
        moss: '#285d50',
        leaf: '#dcefe5',
        citrus: '#d8ed75',
        paper: '#f5f7f3',
        coral: '#e57b5f',
      },
      fontFamily: { sans: ['DM Sans', 'sans-serif'], display: ['Manrope', 'sans-serif'] },
      boxShadow: { panel: '0 12px 40px rgba(24, 51, 47, 0.055)' },
    },
  },
  plugins: [],
};