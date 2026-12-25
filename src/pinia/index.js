import { defineStore } from "pinia"
import { CLOCK_DEFAULTS } from '@/modules/clock/constants'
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
                ...CLOCK_DEFAULTS,
            },
            weatherSet:{
                showWeather:false,
                weatherCardSize:100,
                weatherHideCard:false,
                weatherEffect:true,
                weatherEffectType:'auto',
                weatherShowFPS:false,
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
