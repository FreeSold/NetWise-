package com.wanga.netwise

import android.graphics.*
import org.junit.Test

class BillOcrTest {
    @Test fun readsTransactionList() {
        val image = Bitmap.createBitmap(1080, 1200, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(image)
        canvas.drawColor(Color.WHITE)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        fun line(text: String, y: Int, size: Float = 44f, x: Float = 64f) {
            paint.textSize = size
            paint.color = if (size < 40f) Color.DKGRAY else Color.BLACK
            canvas.drawText(text, x, y.toFloat(), paint)
        }
        line("微信支付账单", 108, 54f)
        line("本月支出 106.50", 205)
        line("收入 500.00", 205, 44f, 680f)
        line("2026年12月21日", 315)
        val transactions = listOf(
            Triple("咖啡店", "-18.50", "15:30"),
            Triple("工资", "+500.00", "11:20"),
            Triple("便利店", "-88.00", "08:15")
        )
        transactions.forEachIndexed { i, (merchant, amount, time) ->
            val y = 460 + i * 230
            line(merchant, y)
            line(amount, y, 48f, 700f)
            line(time, y + 65, 36f)
        }
        for (rows in runOcrFixture(image, "bill-ocr-test")) {
            val text = (0 until rows.length()).joinToString(" ") { rows.getJSONObject(it).getString("text") }
            check(listOf("18.50","500.00","88.00").all { text.contains(it) }) { text }
        }
    }
}
