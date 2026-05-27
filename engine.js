const admin = require("firebase-admin");
const axios = require("axios");
const express = require("express");

const app = express();
const PORT = process.env.PORT || 3000;

// نظام الأمان الذكي: قراءة المفتاح من ملف (إذا كان على الهاتف) أو من السحابة (Render)
let serviceAccount;
try {
    serviceAccount = require("./key.json");
    console.log("تم العثور على ملف key.json المحلي.");
} catch (err) {
    console.log("جاري الاتصال عبر متغيرات البيئة السحابية...");
    serviceAccount = {
        projectId: process.env.FIREBASE_PROJECT_ID,
        clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
        // معالجة الفواصل السطرية في المفتاح السري للسحابة
        privateKey: process.env.FIREBASE_PRIVATE_KEY ? process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n') : undefined
    };
}

// تهيئة فايربيس
admin.initializeApp({
  credential: admin.credential.cert(serviceAccount)
});
const db = admin.firestore();

const SYMBOL = "BTCUSDT";
const TIMEFRAME = "1H";
const BIN_STEP = 10;

function roundToBin(price, step) {
    return Math.floor(price / step) * step;
}

async function fetchAndCalculateBinanceOrderFlow() {
    try {
        const url = `https://data-api.binance.vision/api/v3/klines?symbol=${SYMBOL}&interval=1m&limit=60`;
        const response = await axios.get(url);
        const klines = response.data;

        if (!klines || klines.length === 0) return;

        let totalVolumeUsdt = 0;
        let volumeProfileBins = {};
        let lastPrice = parseFloat(klines[klines.length - 1][4]);

        klines.forEach(candle => {
            const high = parseFloat(candle[2]), low = parseFloat(candle[3]), close = parseFloat(candle[4]);
            const volumeUsdt = parseFloat(candle[7]), takerBuyUsdt = parseFloat(candle[10]);
            const sellUsdt = volumeUsdt - takerBuyUsdt;

            totalVolumeUsdt += volumeUsdt;
            const typicalPrice = (high + low + close) / 3;
            const binPrice = roundToBin(typicalPrice, BIN_STEP).toString();

            if (!volumeProfileBins[binPrice]) volumeProfileBins[binPrice] = { buyVol: 0, sellVol: 0 };
            volumeProfileBins[binPrice].buyVol += takerBuyUsdt;
            volumeProfileBins[binPrice].sellVol += sellUsdt;
        });

        const marketData = {
            lastPrice: lastPrice,
            totalVolumeUsdt: totalVolumeUsdt,
            timestamp: admin.firestore.FieldValue.serverTimestamp(),
            volumeProfileBins: volumeProfileBins
        };

        const docId = `BINANCE_${SYMBOL}_${TIMEFRAME}`;
        await db.collection("market_summaries").doc(docId).set(marketData);
        console.log(`[${new Date().toLocaleTimeString()}] ✅ تحديث السحابة لـ ${SYMBOL} ناجح.`);

    } catch (error) {
        console.error("❌ خطأ في سحب البيانات:", error.message);
    }
}

// تشغيل المحرك كل 15 ثانية
fetchAndCalculateBinanceOrderFlow();
setInterval(fetchAndCalculateBinanceOrderFlow, 15000);

// إنشاء خادم ويب بسيط لإبقاء Render في وضع العمل
app.get('/', (req, res) => {
    res.send(`محطة التحليل الكمي تعمل بنجاح! آخر تحديث: ${new Date().toLocaleTimeString()}`);
});

app.listen(PORT, () => {
    console.log(`🚀 المحرك يعمل على المنفذ ${PORT}`);
});
