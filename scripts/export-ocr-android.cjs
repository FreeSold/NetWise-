const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const bills = process.argv.includes('--bills');
const out = path.resolve(__dirname,'../test-results', bills ? 'bills' : '.');
fs.mkdirSync(out,{recursive:true});
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
const adb = sdk ? path.join(sdk,'platform-tools',process.platform==='win32'?'adb.exe':'adb') : 'adb';
const run = (...args)=>execFileSync(adb,['-s',process.argv[2] || 'emulator-5554',...args]);
if(!run('emu','avd','name').toString().includes('NetWise_API34')) throw Error('Expected NetWise_API34');
const log = run('shell','am','instrument','-w','-e','class',bills ? 'com.wanga.netwise.BillOcrTest' : 'com.wanga.netwise.ScreenshotOcrTest','com.wanga.netwise.test/androidx.test.runner.AndroidJUnitRunner');
fs.writeFileSync(path.join(out,'android.txt'),log);
console.log(log.toString());
for(const file of ['input.png','outputs.json']){
  const data = run('exec-out','run-as','com.wanga.netwise','cat',(bills ? 'cache/bill-ocr-test/' : 'cache/ocr-test/')+file);
  if(file.endsWith('.json')) JSON.parse(data.toString());
  fs.writeFileSync(path.join(out,file),data);
}
if(!log.toString().includes('OK (1 test)')) process.exitCode=1;

