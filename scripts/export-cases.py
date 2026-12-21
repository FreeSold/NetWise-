"""Run py -3 scripts/export-cases.py after exporting tests. Requires openpyxl and Pillow."""
from pathlib import Path
import json, re
from datetime import datetime, timezone, timedelta
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font, Alignment, PatternFill
from openpyxl.drawing.image import Image
from openpyxl.utils import get_column_letter

root = Path(__file__).resolve().parents[1] / "test-results"
def read(name):
    return (root / name).read_text(encoding="utf-8-sig")

r = json.loads(read("vitest.json"))
outputs = json.loads(read("outputs.json"))
log = read("android.txt")
data = {}
def cases(name, group, step, text):
    data[name] = (group, step, [row.split("|") for row in text.strip().splitlines()])

cases("amounts", "金额识别", "处理输入并检查金额或提醒", """
千分位异常|1,23000|不提取金额
小数超过两位|12.456|不提取金额
百分比|4.30%|不提取金额
字母混入整数|2O2O|不提取金额
日期|2026-01-12|不提取金额
时间|10:34|不提取金额
金额带万字单位|1万|不提取金额
数字被隐藏|123***|不提取金额
全角符号及空格|￥１２，３４５．６７元、12 345.67|两者均为 12345.67
字母 O 纠错|支付宝 / 余额宝 1O,OOO.OO|10000，并提示核对
双列乱序|招行总资产 300，基金与理财下方分别为 100、200，按反序输入|基金 100、理财 200，总额 300
零钱与零钱通|零钱通 834.10、零钱 10.20，再单独测零钱通|分别计入 10.20 和 834.10，单测仅一条
防止误取收益|余额宝下方为昨日收益 12.00|不提取资产
总资产缺失|09:41 / 总资产 / 基金 200|不将时间或基金金额当作总额
同一标签有多个金额|零钱下一行 900，另有零钱 20|选同行 20，提醒多个金额
自定义锚点|我的余额 122.20、本日收益 20.50，乱序输入|取 122.20
英文锚点空格|My Balance ￥1,234.00|取 1234
低置信度|微信零钱 100.03，置信度 0.72|保留 100.03，提示核对
小数格式错误|微信零钱 ￥1,23.456|不截取部分数字作为金额
""")
cases("exportedResults","输出回放","将文字和坐标传给解析器","""
PaddleOCR 回放|outputs.json 中的 PaddleOCR 结果|支付宝理财页，仅余额宝现金 1234.56
ML Kit 回放|outputs.json 中的 ML Kit 结果|支付宝理财页，仅余额宝现金 1234.56
""")
cases("shared","文本处理","执行金额或文本处理函数","""
整数与小数|1234.56、0|分别返回 1234.56 和 0
千分位与空格|1,234,567.8、12 345|分别返回 1234567.8 和 12345
无数字|abc、空字符串|均返回 null
货币单位标准化|人民币 1,234 元|CNY1234
摘要格式|活期、1234.5、cash|含活期、1,234.50、现金
""")
cases("templates","页面规则","解析给定页面文本","""
招行财产页|招商银行 / 我的总资产 1,000,000.00 / 活期 5,432.10|识别为招行财产页，活期现金 5432.10
支付宝理财页|支付宝 / 余额宝 3,210.50|支付宝理财页，余额宝 3210.50
自定义规则|自定义锚点下一行为 9,999.00|自定义条目“我的条目”，金额 9999
""")
cases("assetHistoryDb.summary","资产快照","确定归属或汇总最新快照","""
内置页面|alipay_wealth|归属 alipay_wealth
多个自定义模块|unknown，mod-a 和 mod-b|取 mod-a
未知页面|unknown，无模块|返回 unknown
同平台更新|支付宝 1 月 1 日 100，次日 250|总额和现金均为 250
多平台合并|支付宝 1000，招行 500|总额 1500
自定义股票模块|m-stock 两次快照 10、99|股票和总额均为 99
""")
cases("importImageHashDedup","导入去重","按导入日期过滤图片哈希","""
当日无记录|当日 a、b，其他日期有 x|保留 a、b
当日重复|已有 dup、old，输入 dup、new|仅保留 new
过滤空值|ok、空字符串、x|保留 ok、x
""")
cases("bills","账单管理","执行账单规则或模拟文件操作","""
乱序多笔与汇总|昨天、咖啡 -18.50、工资 +1200、本月支出|只提取两笔，收支和日期正确
下一行日期|便利店、转账，日期和时间在下方|金额、日期和时间关联对应交易
缺失方向和日期|商户 18.50|禁止未补全的记录入账
排除干扰|交易失败、折扣、合计和多余小数|不提取交易
重复识别|重复截图、重叠行、不同编号|标注疑似重复，区分独立编号
日历区间|2026 元旦与 2024 闰日|日期使用本地年月日
手工校验|0、负数、三位小数、错误日期等|拒绝非法值，合法千分位转金额
组合筛选|两笔不同平台与方向，按金额日期等组合过滤|列表与收支汇总保持一致
反向范围|起始日期或金额大于上限|阻止应用
首次读取|账单文件不存在|空列表且不写入
账单生命周期|批量保存两笔、编辑一笔、删除另一笔|重读结果正确，仅写账单文件
损坏保护|无法解密的旧账单|停止写入
替换失败|模拟磁盘错误|原始账单保留
并发提交|两次同时新增|两笔均保留
""")

bill_log = read("bills/android.txt")
bill_outputs = json.loads(read("bills/outputs.json"))
cases("billReplay","账单回放","按坐标解析并统计","""
PaddleOCR 三笔交易|账单实测原始坐标和文字|收入 500、支出 106.50、结余 393.50，日期时间正确
ML Kit 三笔交易|账单实测原始坐标和文字|收入 500、支出 106.50、结余 393.50，日期时间正确
""")
wb = Workbook()
wb.remove(wb.active)
def paint(c,bg,fg="16314F",bold=False,size=11):
    c.font = Font(name="Microsoft YaHei",size=size,bold=bold,color=fg)
    c.fill = PatternFill("solid",fgColor=bg)
    c.alignment = Alignment(vertical="center",wrap_text=True,indent=1)

def sheet(name,title,note,widths,headers):
    ws = wb.create_sheet(name)
    ws.sheet_view.showGridLines=False
    ws.sheet_view.zoomScale=85
    ws.freeze_panes="C4"
    ws.sheet_properties.pageSetUpPr.fitToPage=True
    ws.page_setup.orientation="landscape"
    ws.page_setup.paperSize=ws.PAPERSIZE_A3
    ws.page_setup.fitToWidth=1
    ws.page_setup.fitToHeight=0
    ws.print_title_rows="1:3"
    for i,width in enumerate(widths,1):
        ws.column_dimensions[get_column_letter(i)].width=width
    for i,v in enumerate([title,note],1):
        ws.merge_cells(start_row=i,end_row=i,start_column=1,end_column=len(widths))
        ws.cell(i,1,v)
        paint(ws.cell(i,1),"123056" if i==1 else "E6F0FF","FFFFFF" if i==1 else "224777",True,16 if i==1 else 11)
        ws.row_dimensions[i].height=36
    ws.append(headers.split("|"))
    for c in ws[3]: paint(c,"2165A6","FFFFFF",True)
    ws.row_dimensions[3].height=27
    return ws

def add(ws,values,height=48):
    ws.append(values)
    ws.row_dimensions[ws.max_row].height=height
    for c in ws[ws.max_row]:
        paint(c,"EFF5FB" if c.row%2==0 else "FFFFFF")
        if c.value=="通过": paint(c,"D5F5E9","00654C",True)
        if c.value in ("失败","跳过"): paint(c,"FFE4DD","AA361B",True)

stamp = datetime.fromtimestamp(r["startTime"]/1000, timezone(timedelta(hours=8))).strftime("%Y-%m-%d %H:%M")
ok = "OK (1 test)" in log
bill_ok = "OK (1 test)" in bill_log
count = r["numTotalTests"]+2
ws = sheet("测试用例",f"NetWise    /    测试用例     ·     共 {count} 项     ·     通过 {r['numPassedTests']+int(ok)+int(bill_ok)} 项",
    f"Vitest {stamp}（北京时间）   |   单元测试按断言结果记录，未单独采集返回值。AND-01 和 AND-02 调用真实引擎，原图及输出见后两页。",
    [14,16,26,38,30,38,27,12,15,54],"编号|模块|测试场景|测试输入|操作步骤|预期结果|实际结果|状态|耗时（ms）|用例来源")
duration = re.search(r"Time: ([0-9.]+)",log)
add(ws,["AND-01","设备实测","中文金额及文字框","Android 14 模拟器，合成图 input.png","同一图片分别运行 PaddleOCR 和 ML Kit","各识别出支付宝、余额宝、1234.56，文字框宽高均大于零","见第二页逐行数据","通过" if ok else "失败",float(duration[1])*1000 if duration else None,"ScreenshotOcrTest.kt / readsChineseBalanceAndCoordinates"])
bill_time = re.search(r"Time: ([0-9.]+)",bill_log)
add(ws,["AND-02","设备实测","三笔交易截图","Android 14，bills/input.png","两套引擎分别识别","各读出 18.50、500.00、88.00","见账单实测页","通过" if bill_ok else "失败",float(bill_time[1])*1000 if bill_time else None,"BillOcrTest.kt / readsTransactionList"])
index=0
for suite in r["testResults"]:
    name=Path(suite["name"]).name.split(".test.ts")[0]
    group,step,items=data[name]
    for t,(scenario,inp,expected) in zip(suite["assertionResults"],items,strict=True):
        index+=1
        status={"passed":"通过","failed":"失败","skipped":"跳过"}.get(t["status"],t["status"])
        actual="全部断言成立" if status=="通过" else " ".join(t.get("failureMessages",[])) or status
        add(ws,[f"UT-{index:02}",group,scenario,inp,step,expected,actual,status,round(t["duration"],3) if t.get("duration") is not None else None,name+".test.ts / "+t["title"]],60)
ws.auto_filter.ref=f"A3:J{ws.max_row}"
ev=sheet("双引擎实测","AND-01    /    双引擎识别原始记录","同一张 900 × 640 合成图。坐标原点为左上角，单位为像素。置信度不代表总体准确率。",[20,20,14,14,14,14,25],"引擎|实际识别文字|左侧 X|顶部 Y|宽度|高度|置信度")
ev.freeze_panes="A4"
for engine,lines in outputs.items():
    for row in lines:
        f=row["frame"]
        add(ev,[engine,row["text"],f["left"],f["top"],f["width"],f["height"],row.get("confidence","接口未返回")],25)
        if "confidence" in row: ev.cell(ev.max_row,7).number_format="0.0000%"
ev.merge_cells("A11:G11")
ev["A11"]="实际输入图     /     input.png"
paint(ev["A11"],"123056","FFFFFF",True)
ev.row_dimensions[11].height=26
img=Image(root/"input.png")
img.width,img.height=675,480
ev.add_image(img,"A12")
ev.print_area="A1:G37"
b = sheet("账单实测","AND-02    /    多笔账单列表","合成截图。原始文本保留识别错字，金额和日期汇总见回放用例。",[20,27,14,14,14,14,23],"引擎|识别原文|左侧 X|顶部 Y|宽度|高度|置信度")
b.freeze_panes="A4"
for engine,lines in bill_outputs.items():
    for row in lines:
        f=row["frame"]
        add(b,[engine,row["text"],f["left"],f["top"],f["width"],f["height"],row.get("confidence","接口未返回")],23)
        if "confidence" in row: b.cell(b.max_row,7).number_format="0.0000%"
bill_img=Image(root/"bills/input.png")
bill_img.width,bill_img.height=540,600
b.add_image(bill_img,"A"+str(b.max_row+2))
b.print_area="A1:G"+str(b.max_row+33)
dest=root/"NetWise-测试用例（含账单）.xlsx"
wb.save(dest)
check=load_workbook(dest)
assert check.worksheets[0].max_row==count+3 and len(check.worksheets[1]._images)==1
print(dest, count, check.sheetnames)

