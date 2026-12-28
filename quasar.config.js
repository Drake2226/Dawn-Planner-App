import { defineConfig } from '#q-app'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const srcRoot = fileURLToPath(new URL('./src', import.meta.url))

export default defineConfig(() => {
  return {
    boot: ['database'],
    css: ['app.scss'],
    extras: [],
    build: {
      target: {
        browser: ['es2022', 'chrome100', 'safari15', 'firefox100'],
        node: 'node24'
      },
      vueRouterMode: 'hash',
      publicPath: process.env.PAGES_BASE_PATH || '/',
      sourceMap: false,
      htmlMinify: true,
      alias: {
        src: srcRoot,
        boot: join(srcRoot, 'boot'),
        components: join(srcRoot, 'components'),
        composables: join(srcRoot, 'composables'),
        layouts: join(srcRoot, 'layouts'),
        pages: join(srcRoot, 'pages'),
        router: join(srcRoot, 'router'),
        services: join(srcRoot, 'services'),
        stores: join(srcRoot, 'stores'),
        database: join(srcRoot, 'database'),
        utils: join(srcRoot, 'utils'),
        assets: join(srcRoot, 'assets')
      },
      vitePlugins: []
    },
    framework: {
      plugins: ['Dark'],
      config: {
        dark: 'auto',
        brand: {
          primary: '#A97862',
          secondary: '#88818A',
          accent: '#DCD2FF',
          positive: '#5DAA84',
          negative: '#E27D7D',
          info: '#7BA7D9',
          warning: '#E2AE4A',
          dark: '#34313A',
          'dark-page': '#2A2830'
        }
      },
      autoImportComponentCase: 'combined'
    },
    animations: [],
    capacitor: {
      hideSplashscreen: true
    },
    devServer: {
      host: '127.0.0.1',
      port: 9000,
      open: false
    }
  }
})
