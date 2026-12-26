import react from '@vitejs/plugin-react'
import path from 'path'

export default {
    plugins: [react()],
    define: {
        __BUILD_ID__: JSON.stringify(new Date().toISOString().slice(0, 16).replace('T', ' '))
    },
    root: 'src/',
    // Env lives at the repo root, not next to index.html, so VITE_TURN_*
    // and VITE_ICE_ENDPOINT can be set in a root .env or by CI.
    envDir: import.meta.dirname,
    publicDir: "../public/",
    base: './',
    resolve: {
        alias: {
            'three-stdlib': path.resolve(import.meta.dirname, 'node_modules/three-stdlib')
        }
    },
    build: {
        outDir: '../docs',
        emptyOutDir: true,
        sourcemap: false,
        // three on its own is over the default 500 kB; scripts/check-size.mjs
        // is what actually guards the download.
        chunkSizeWarningLimit: 900,
        rolldownOptions: {
            // The game, and the page a phone opens to become a controller.
            input: ['index.html', 'pad.html'].map((page) => path.resolve(import.meta.dirname, 'src', page)),
            output: {
                // The libraries are most of the download and change only when
                // a dependency does. In files of their own they stay cached
                // when the game is updated.
                codeSplitting: {
                    groups: [
                        { name: 'three', test: /node_modules[\\/]three[\\/]/ },
                        { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ }
                    ]
                }
            }
        }
    }
}
