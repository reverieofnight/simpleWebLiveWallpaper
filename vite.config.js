import { fileURLToPath, URL } from 'node:url'

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { createSvgIconsPlugin } from "vite-plugin-svg-icons";
import path from 'path';

// 开发用示例壁纸仅在开发服务器加载，生产构建时替换为空模块，避免示例图片被打包进输出目录
function excludeDevSamplesPlugin() {
  const virtualId = '\0virtual:dev-samples';
  return {
    name: 'exclude-dev-samples',
    enforce: 'pre',
    resolveId(source) {
      if (/samples[\\/]backgroundImages(\.js)?$/.test(source)) {
        return virtualId;
      }
      return null;
    },
    load(id) {
      if (id === virtualId) {
        return 'export default []';
      }
      return null;
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ command }) => ({
  base:'./',
  plugins: [
    vue(),
    createSvgIconsPlugin({
      // 指定目录(svg存放目录）
      iconDirs: [path.resolve(process.cwd(), "src/assets/svgs")],
      // 使用 svg 图标的格式（name为图片名称）
      symbolId: "icon-[name]",
      //生成组件插入位置 只有两个值 boby-last | body-first
      inject: 'body-last'
    }),
    ...(command === 'build' ? [excludeDevSamplesPlugin()] : []),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    }
  },
  // 打包配置
  build:{
    target:'modules',
    outDir:'D:/SteamLibrary/steamapps/common/wallpaper_engine/projects/myprojects/simpleweblivewal/',
    emptyOutDir: true, // 构建时清空该目录
  },
}))
