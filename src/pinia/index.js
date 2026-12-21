import { defineStore } from "pinia"
const store = {
    state:() => {
        return {
            bgSet:{
                showBackground:'',
                backgroundType:'',
                wallpaperSource:'',
                onlineCategory:'',
                onlineResolution:'',
                onlineKeyword:'',
                onlineLoading:false,
                onlineError:'',
                filePath:'',
                videoFilePath:'',
                videoVolume:'',
                duration:'',
                switchAnimation:'',
            },
            clockSet:{
                showClock:false,
            },
            weatherSet:{
                showWeather:false,
                cityCode:'',
                apiKey:'',
            },
            visSet:{
                audioVisualizer:false,
                enableBar:false,
                enableCircle:false,
                barFillEffect:'semiTransparent',
                circleFillEffect:'frosted',
                showFPS:false,
            },
            fpsLimit:'',
        }
    },
    actions:{
        
    },
    getters:{

    }
}
export const useStore = defineStore('store',store);