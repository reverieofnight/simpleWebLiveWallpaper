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
                slideSwitching:false,
                onlineError:'',
                filePath:'',
                videoFilePath:'',
                videoVolume:'',
                duration:'',
                switchAnimation:'',
            },
            clockSet:{
                showClock:false,
                clockHourFormat:'24',
                clockShowSeconds:true,
                clockDateFormat:'en',
                clockOpacity:100,
                clockFont:'digital',
                clockFontSize:100,
            },
            weatherSet:{
                showWeather:false,
                cityCode:'',
                apiKey:'',
            },
            visSet:{
                audioVisualizer:false,
                enableBar:false,
                bottomStyle:'bar',
                enableCircle:true,
                barFillEffect:'frosted',
                barSemiOpacity:40,
                barShadow:true,
                circleFillEffect:'none',
                circleSemiOpacity:20,
                circleShadow:true,
                showFPS:false,
                forcePreview:false,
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