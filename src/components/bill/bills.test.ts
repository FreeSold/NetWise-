import { beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "expo-file-system";
import { queryBillEntries, saveBillChange } from "../../storage/billHistoryDb";
import { parseBillList } from "./billOcr";
import { billDailyTrend, createBillDuplicateIndex, draftError, emptyFilter, filterError, localDay, possibleDuplicate, range, selectBills, toEntry, type Draft } from "./model";

const now = new Date(2026,0,1,0,15);
const base: Draft = { id:"a",description:"咖啡",amount:"10.10",date:"2026-01-01",type:"expense",
  tradeType:"catering",platform:"wechat" };
const first = toEntry(base);
const second = toEntry({...base,id:"b",description:"工资",type:"income",platform:"cmb",tradeType:"salary",amount:"20.20"});
function cell(text:string, left:number, top:number) {
  return {text,frame:{width:100,height:24,left,top}};
}
const parse = (...rows:string[]) => parseBillList(rows.map(text=>({text})),"hash",now);

describe("账单列表识别",()=>{
  it("索引查重与逐条查重保持一致并包含本批新增",()=>{
    const index = createBillDuplicateIndex([first]);
    const repeated = {...base,id:"copy"};
    expect(index.has(repeated)).toBe(possibleDuplicate(repeated,first));
    index.add(repeated);
    expect(index.has({...repeated,id:"copy-2"})).toBe(true);
    expect(index.has({...repeated,id:"other-platform",platform:"cmb"})).toBe(false);
  });
  it("乱序坐标按行匹配，并排除汇总",()=>{
    const rows = parseBillList([
      cell("+1,200.00",500,210),cell("微信支付",20,0),cell("昨天",20,95),cell("咖啡",20,150),
      cell("工资",20,212),cell("−18.50",500,151),cell("本月支出",20,50),cell("123.45",500,51)
    ],"sample",now);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({description:"咖啡",amount:"18.50",date:"2025-12-31",type:"expense",tradeType:"catering",platform:"wechat"});
    expect(rows[1]).toMatchObject({description:"工资",amount:"1200.00",type:"income"});
  });
  it("关联下一行的交易日期和时间",()=>{
    const rows = parse("支付宝","便利店 -￥10.20","12月30日 16:45","转账 +80.00","2025-12-29 08:55");
    expect(rows[0]).toMatchObject({time:"16:45",platform:"alipay",tradeType:"shopping"});
    expect(rows[1]).toMatchObject({date:"2025-12-29",time:"08:55",type:"income"});
    expect(parse("2025 年 12 月 30 日","早餐 -1.10","9 : 30")[0]).toMatchObject({date:"2025-12-30",time:"09:30"});
  });
  it("无方向和日期时必须补全",()=>{
    const [d] = parse("商户 18.50");
    expect(d.type).toBe("");
    expect(d.date).toBe("");
    expect(()=>toEntry(d)).toThrow();
  });
  it("忽略失败交易、比例和错误金额",()=>{
    expect(parse("交易失败 -10.00","折扣 5%","合计 800.00","消费 12.345")).toEqual([]);
  });
  it("重复图片和重叠交易均提示，独立交易编号可区分",()=>{
    const [a] = parse("今天","咖啡 -10.10");
    expect(possibleDuplicate({...a,id:"new"},toEntry(a))).toBe(true);
    expect(possibleDuplicate({...a,id:"next",importKey:"other"},toEntry(a))).toBe(true);
    expect(possibleDuplicate({...a,id:"next",importKey:"other",transactionId:"1"},{...a,transactionId:"2"})).toBe(false);
  });
});

describe("账单编辑与筛选",()=>{
  it("按本地日历计算本年本月和今天",()=>{
    expect(localDay(now)).toBe("2026-01-01");
    expect(range("本年",now)).toEqual({start:"2026-01-01",end:"2026-01-01"});
    expect(range("本月",new Date(2024,1,29)).start).toBe("2024-02-01");
    expect(range("今天",now).start).toBe("2026-01-01");
  });
  it("拒绝无效日期、非正金额、错误精度及时间",()=>{
    for (const amount of ["0","-1","1.001","1e9","1,23"]) expect(draftError({...base,amount})).toBeTruthy();
    expect(draftError({...base,date:"2026-02-29"})).toBeTruthy();
    expect(draftError({...base,time:"25:30"})).toBeTruthy();
    expect(toEntry({...base,amount:"1,000.01"}).amount).toBe(1000.01);
  });
  it("组合筛选按闭区间返回明细和结余",()=>{
    const f = {...emptyFilter,...range("今天",now),min:"10.10",max:"10.10",search:"咖啡"};
    const result = selectBills([first,second],{...f,platforms:["wechat"],type:"expense",categories:["catering"]});
    expect(result).toEqual({rows:[first],totalIncome:0,totalExpense:10.1,balance:-10.1});
    expect(selectBills([first,second],{...emptyFilter,platforms:["cmb"]}).rows).toEqual([second]);
    expect(selectBills([first,second],emptyFilter).balance).toBe(10.1);
  });
  it("拒绝反向日期和金额范围",()=>{
    expect(filterError({...emptyFilter,start:"2026-02-01",end:"2026-01-01"})).toBeTruthy();
    expect(filterError({...emptyFilter,min:"50",max:"2"})).toBeTruthy();
  });
  it("按当前周范围生成每日收支净额折线数据",()=>{
    const week = range("本周", now);
    expect(week).toEqual({start:"2025-12-29",end:"2026-01-01"});
    const trend = billDailyTrend([first,second], {...emptyFilter,...week});
    expect(trend.net).toEqual([
      {date:"2025-12-29",total:0}, {date:"2025-12-30",total:0}, {date:"2025-12-31",total:0},
      {date:"2026-01-01",total:10.1}
    ]);
    expect(trend.income[3].total).toBe(20.2);
    expect(trend.expense[3].total).toBe(10.1);
    expect(range("本周",new Date(2024,0,1))).toEqual({start:"2024-01-01",end:"2024-01-01"});
    const emptyRange = billDailyTrend([first,second], {...emptyFilter,start:"2026-01-02",end:"2026-01-07"});
    expect(emptyRange.net).toEqual([
      {date:"2026-01-02",total:0}, {date:"2026-01-03",total:0}, {date:"2026-01-04",total:0},
      {date:"2026-01-05",total:0}, {date:"2026-01-06",total:0}, {date:"2026-01-07",total:0}
    ]);
  });
  it("没有选中账单时仍按显式日期范围输出零值日",()=>{
    const trend = billDailyTrend([first], {...emptyFilter,start:"2026-01-02",end:"2026-01-03"});
    expect(trend.net).toEqual([{date:"2026-01-02",total:0},{date:"2026-01-03",total:0}]);
  });
  it("额外金额筛选排除全部记录时仍保留选中周期的日期轴",()=>{
    const trend = billDailyTrend([first], {...emptyFilter,start:"2026-01-01",end:"2026-01-03",min:"99"});
    expect(trend.income).toEqual([{date:"2026-01-01",total:0},{date:"2026-01-02",total:0},{date:"2026-01-03",total:0}]);
    expect(trend.expense).toEqual(trend.income);
  });
});

describe("账单文件隔离",()=>{
  const files = new Map<string,string>();
  const uri = fs.documentDirectory+"bill_store.enc.json";
  beforeEach(()=>{
    files.clear();
    vi.clearAllMocks();
    vi.mocked(fs.getInfoAsync).mockImplementation(async path=>({exists:files.has(path),uri:path,isDirectory:false,size:1,modificationTime:1}));
    vi.mocked(fs.readAsStringAsync).mockImplementation(async path=>files.get(path)!);
    vi.mocked(fs.writeAsStringAsync).mockImplementation(async (path,data)=>{ files.set(path,data); });
    vi.mocked(fs.moveAsync).mockImplementation(async ({from,to})=>{ files.set(to,files.get(from)!);files.delete(from); });
  });
  it("首次读取为空，不写入随机记录",async()=>{
    expect(await queryBillEntries()).toEqual([]);
    expect(fs.writeAsStringAsync).not.toHaveBeenCalled();
  });
  it("批量保存、重读、编辑、删除只写账单文件",async()=>{
    await saveBillChange({add:[first,second]});
    expect(files.get(uri)).not.toContain("咖啡");
    expect(await queryBillEntries()).toEqual([first,second]);
    await saveBillChange({update:{...first,amount:12}});
    await saveBillChange({remove:"b"});
    expect(await queryBillEntries()).toEqual([{...first,amount:12}]);
    expect([...files.keys()]).toEqual([uri]);
    for (const [path] of vi.mocked(fs.writeAsStringAsync).mock.calls) expect(path).toBe(uri+".tmp");
    expect(fs.deleteAsync).not.toHaveBeenCalled();
  });
  it("密文异常时禁止写入",async()=>{
    files.set(uri,"broken");
    await expect(saveBillChange({add:[first]})).rejects.toThrow();
    expect(files.get(uri)).toBe("broken");
    expect(fs.writeAsStringAsync).not.toHaveBeenCalled();
  });
  it("替换失败时保留原账单",async()=>{
    await saveBillChange({add:[first]});
    vi.mocked(fs.moveAsync).mockRejectedValueOnce(new Error("磁盘错误"));
    await expect(saveBillChange({remove:"a"})).rejects.toThrow();
    expect(await queryBillEntries()).toEqual([first]);
  });
  it("并发保存不丢记录",async()=>{
    await Promise.all([saveBillChange({add:[first]}),saveBillChange({add:[second]})]);
    expect(await queryBillEntries()).toEqual([second,first]);
  });
});
