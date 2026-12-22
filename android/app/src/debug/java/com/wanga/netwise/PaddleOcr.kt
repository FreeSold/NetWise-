package com.wanga.netwise

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Rect
import android.net.Uri
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.*
import com.facebook.react.uimanager.ViewManager
import java.nio.FloatBuffer
import java.util.concurrent.Executors
import kotlin.math.*

class PaddlePackage : ReactPackage {
    override fun createNativeModules(context: ReactApplicationContext) = listOf(PaddleOcr(context))
    override fun createViewManagers(context: ReactApplicationContext) = emptyList<ViewManager<*, *>>()
}

class PaddleOcr(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
    private val worker = Executors.newSingleThreadExecutor()
    private val engine = lazy { ScreenshotOcr(context) }
    override fun getName() = "NetWisePaddle"

    @ReactMethod
    fun recognize(uri: String, promise: Promise) {
        worker.execute {
            try {
                val source = Uri.parse(uri)
                require(source.scheme == "content" || source.scheme == "file")
                val options = BitmapFactory.Options().apply { inJustDecodeBounds = true; inSampleSize = 1 }
                fun decode() = context.contentResolver.openInputStream(source)?.use {
                    BitmapFactory.decodeStream(it, null, options)
                }
                decode()
                require(options.outWidth > 0 && options.outHeight > 0)
                while (max(options.outWidth, options.outHeight) / options.inSampleSize > 4096)
                    options.inSampleSize *= 2
                options.inJustDecodeBounds = false
                val bitmap = requireNotNull(decode())
                try {
                    promise.resolve(engine.value.run(bitmap))
                } finally {
                    bitmap.recycle()
                }
            } catch (e: LinkageError) {
                promise.reject("PADDLE_RUNTIME", "设备不支持当前推理库，请换用 ML Kit", e)
            } catch (e: Exception) {
                promise.reject("PADDLE_OCR", "PaddleOCR 识别失败，请换用 ML Kit", e)
            }
        }
    }

    override fun invalidate() {
        worker.execute { if (engine.isInitialized()) engine.value.close() }
        worker.shutdown()
        super.invalidate()
    }
}

// PP-OCRv4 mobile, upright screenshots only. All coordinates refer to the decoded image.
internal class ScreenshotOcr(private val context: Context) {
    private val env = OrtEnvironment.getEnvironment()
    private fun load(name: String) = OrtSession.SessionOptions().use { options ->
        options.setIntraOpNumThreads(2)
        context.assets.open("ocr/$name.onnx").use { env.createSession(it.readBytes(), options) }
    }
    private val detector = load("det")
    private val recognizer = try { load("rec") } catch (e: Exception) { detector.close(); throw e }
    private val alphabet = listOf("") + recognizer.metadata.customMetadata.getValue("character").lines() + " "

    fun close() {
        detector.close()
        recognizer.close()
    }

    private fun infer(session: OrtSession, source: Bitmap, w: Int, h: Int, padded: Int = w): FloatArray {
        val scaled = Bitmap.createScaledBitmap(source, w, h, true)
        val pixels = IntArray(w * h)
        scaled.getPixels(pixels, 0, w, 0, 0, w, h)
        if (scaled !== source) scaled.recycle()
        val data = FloatArray(3 * h * padded)
        val mean = floatArrayOf(.485f, .456f, .406f)
        val std = floatArrayOf(.229f, .224f, .225f)
        // BGR, CHW. Recognition pads on the right after normalization.
        for (c in 0..2) for (y in 0 until h) for (x in 0 until w) {
            val v = ((pixels[y*w+x] ushr (8*c)) and 255) / 255f
            data[(c*h+y)*padded+x] = if (session === detector) (v-mean[c])/std[c] else v*2-1
        }
        val shape = longArrayOf(1, 3, h.toLong(), padded.toLong())
        OnnxTensor.createTensor(env, FloatBuffer.wrap(data), shape).use { tensor ->
            session.run(mapOf(session.inputNames.first() to tensor)).use { result ->
                val output = (result[0] as OnnxTensor).floatBuffer
                return FloatArray(output.remaining()).also { output.get(it) }
            }
        }
    }

    private fun detect(image: Bitmap): List<Rect> {
        val scale = min(1.0, 1280.0 / max(image.width, image.height))
        fun size(n: Int) = max(1, (scale * n / 32).roundToInt()) * 32
        val w = size(image.width)
        val h = size(image.height)
        val mask = infer(detector, image, w, h)
        require(mask.size == w*h)
        val queue = IntArray(w*h)
        val boxes = mutableListOf<Rect>()
        // Connected components of the DB probability map, expanded to include glyph edges.
        for (start in mask.indices) {
            if (mask[start] < .3f) continue
            var left = w
            var right = 0
            var top = h
            var bottom = 0
            var head = 0
            var tail = 0
            var score = 0f
            fun add(i: Int) {
                if (mask[i] < .3f) return
                score += mask[i]
                mask[i] = 0f
                queue[tail++] = i
            }
            add(start)
            while (head < tail) {
                val i = queue[head++]
                val x = i % w
                val y = i / w
                left = min(left,x)
                right = max(right,x+1)
                top = min(top,y)
                bottom = max(bottom,y+1)
                if (x > 0) add(i-1)
                if (x+1 < w) add(i+1)
                if (y > 0) add(i-w)
                if (y+1 < h) add(i+w)
            }
            val bw = right-left
            val bh = bottom-top
            if (bw < 4 || bh < 3 || score/tail < .55f) continue
            val pad = max(2, (.75*bw*bh/(bw+bh)).roundToInt())
            boxes.add(Rect(max(0,left-pad)*image.width/w, max(0,top-pad)*image.height/h,
                min(w,right+pad)*image.width/w, min(h,bottom+pad)*image.height/h))
            require(boxes.size <= 300) { "Too many text regions" }
        }
        return boxes
    }

    private fun recognize(crop: Bitmap): Pair<String, Float> {
        val width = ceil(48.0 * crop.width / crop.height).toInt().coerceIn(8, 1024)
        val scores = infer(recognizer, crop, width, 48, max(64, (width+7)/8*8))
        val classes = alphabet.size
        require(scores.size % classes == 0)
        val text = StringBuilder()
        var previous = 0
        var count = 0
        var sum = 0f
        for (offset in scores.indices step classes) {
            var best = 0
            for (i in 1 until classes) if (scores[offset+i] > scores[offset+best]) best = i
            if (best != 0 && best != previous) {
                text.append(alphabet[best])
                sum += scores[offset+best]
                count++
            }
            previous = best
        }
        return text.toString().trim() to sum / max(1,count)
    }

    fun run(image: Bitmap): WritableArray {
        val result = Arguments.createArray()
        for (box in detect(image)) {
            if (box.isEmpty) continue
            val crop = Bitmap.createBitmap(image, box.left, box.top, box.width(), box.height())
            val (text, confidence) = try { recognize(crop) } finally {
                if (crop !== image) crop.recycle()
            }
            if (text.isBlank() || confidence < .45f) continue
            result.pushMap(Arguments.createMap().apply {
                putString("text", text)
                putDouble("confidence", confidence.toDouble())
                putMap("frame", Arguments.createMap().apply {
                    putInt("left",box.left)
                    putInt("top",box.top)
                    putInt("width",box.width())
                    putInt("height",box.height())
                })
            })
        }
        return result
    }
}
