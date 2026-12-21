package com.wanga.netwise

import android.graphics.*
import androidx.test.platform.app.InstrumentationRegistry
import com.facebook.soloader.SoLoader
import com.facebook.react.soloader.OpenSourceMergedSoMapping
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.chinese.ChineseTextRecognizerOptions
import java.util.concurrent.TimeUnit
import org.junit.Test
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

class ScreenshotOcrTest {
    @Test fun readsChineseBalanceAndCoordinates() {
        val image = Bitmap.createBitmap(900, 640, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(image)
        canvas.drawColor(Color.WHITE)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { textSize = 48f }
        canvas.drawText("支付宝", 48f, 105f, paint)
        canvas.drawText("余额宝", 48f, 255f, paint)
        canvas.drawText("1234.56", 535f, 255f, paint)
        val results = runOcrFixture(image,"ocr-test")
        for (rows in results) {
            val actual = (0 until rows.length()).map { rows.getJSONObject(it) }
            for (expected in listOf("支付宝", "余额宝", "1234.56")) {
                check(actual.any { row ->
                    row.getString("text").replace(" ", "") == expected &&
                        row.getJSONObject("frame").run { getInt("width") > 0 && getInt("height") > 0 }
                }) { rows.toString() }
            }
        }
    }
}

internal fun runOcrFixture(image: Bitmap, folder: String): List<JSONArray> {
    val context = InstrumentationRegistry.getInstrumentation().targetContext
    SoLoader.init(context, OpenSourceMergedSoMapping)
    val evidence = File(context.cacheDir, folder).apply { mkdirs() }
    File(evidence, "input.png").outputStream().use {
        check(image.compress(Bitmap.CompressFormat.PNG, 100, it))
    }
    val engine = ScreenshotOcr(context)
    try {
        val lines = engine.run(image).toArrayList()
        val paddle = JSONArray(lines)
        val mlKit = TextRecognition.getClient(ChineseTextRecognizerOptions.Builder().build())
        try {
            val result = Tasks.await(mlKit.process(InputImage.fromBitmap(image, 0)), 30, TimeUnit.SECONDS)
            val google = JSONArray()
            for (line in result.textBlocks.flatMap { it.lines }) {
                google.put(JSONObject().apply {
                    put("text", line.text)
                    line.boundingBox?.let { box ->
                        put("frame", JSONObject().put("left", box.left).put("top", box.top)
                            .put("width", box.width()).put("height", box.height()))
                    }
                })
            }
            val outputs = JSONObject().put("PaddleOCR", paddle).put("ML Kit", google)
            File(evidence, "outputs.json").writeText(outputs.toString(2))
            return listOf(paddle,google)
        } finally {
            mlKit.close()
        }
    } finally {
        image.recycle()
        engine.close()
    }
}
