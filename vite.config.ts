import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 550,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'vendor-abcjs', test: /node_modules\/abcjs\// },
            { name: 'vendor-audio', test: /node_modules\/smplr\// },
            { name: 'vendor-react', test: /node_modules\/(react|react-dom|scheduler|zustand)\// },
          ],
        },
      },
    },
  },
});
