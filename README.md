# FixNhanh S3

Web cho thuê lưu trữ S3 miễn phí, nhiều người dùng, chạy trên MinIO.

## Chạy thử trên máy

Cần Node 24 trở lên và Docker Desktop đang mở.

```powershell
npm run setup
```

```powershell
docker compose up -d --build
```

Khách hàng đăng nhập ở http://localhost:8088/login, quản trị viên ở http://localhost:8088/login/admin. Tài khoản quản trị nằm ở `ADMIN_EMAIL` và `ADMIN_PASSWORD` trong file `.env`
(chỉ có tác dụng ở lần chạy đầu tiên; sau đó đổi mật khẩu trong mục Tài khoản).
Lần build đầu mất vài phút vì MinIO được biên dịch từ mã nguồn.

Muốn sửa code và chạy backend ngoài Docker:

```powershell
npm install; docker compose up -d minio; npm run dev
```

## Gửi file nhanh

Mở http://localhost:8088/gui, thả file vào, bấm **Tải lên và lấy liên kết**. Người gửi và người nhận đều không cần tài khoản. Có thể đặt mật khẩu, số lượt tải và thời hạn; hết hạn thì file tự xoá.

Giới hạn ban đầu: 500 MB mỗi lần gửi, giữ tối đa 7 ngày, 20 lần gửi mỗi ngày cho mỗi mạng, cả kho 20 GB. Quản trị viên đổi các số này, chuyển sang chỉ cho người đã đăng nhập, hoặc tắt hẳn ở **Quản trị > Gửi file**. File nằm trong bucket riêng `he-thong-gui-nhanh`, không tính vào dung lượng của khách.

### Quét virus

File ở mục Gửi file được ClamAV quét trước khi cho tải. File người khác gửi vào **Nhận file** nằm ở khu cách ly, quét sạch mới vào kho của khách; file bị chặn giữ 7 ngày rồi tự xoá, quản trị viên xem ở **Lưu trữ > Hộp nhận file**. File có virus hoặc không quét hết được sẽ bị chặn, quản trị viên và người gửi nhận thông báo. Nếu báo nhầm, quản trị viên mở file đó và bấm **Cho phép tải**. ClamAV tắt thì file mới chờ, không được thả qua.

Cần thêm khoảng 1–2 GB RAM. Bật bằng cách thêm vào `.env` rồi chạy `docker compose up -d`:

```
COMPOSE_PROFILES=scan
CLAMAV_HOST=clamav
```

File cài Linux tự bật khi máy có từ 4 GB RAM; ép bật hoặc tắt bằng `--scan`, `--no-scan`. Giới hạn: mỗi file tối đa 2.000 MB, không đọc được bên trong file nén có mật khẩu, và không phần mềm nào bắt được mọi virus. File khách tự tải vào bucket, nhập từ URL hoặc gửi qua access key không được quét.

## App Windows quản lý kho

`apps/FixNhanhKho.exe`, tải ở mục **App Windows** trên web (`/chup`). Duyệt kho, kéo file hoặc thư mục vào để tải lên, kéo ra thư mục Windows để tải về, chuyển bằng cách thả vào thư mục hay kho khác, tìm, đổi tên, xoá, lấy link. Menu Kho, File, Công cụ có phím tắt. Cài riêng với app chụp, đăng nhập riêng.

- Ba file chạy một lúc. Tải về tự nối tiếp khi rớt mạng; tải lên file lớn gửi lại phần bị lỗi. Hết phiên thì mời đăng nhập rồi chạy tiếp.
- Tên trong kho mà Windows cấm (`:`, `?`, `CON`...) được đổi ký tự cấm thành `_` khi tải về. File tải về được đánh dấu "từ Internet" như trình duyệt.
- Menu Kho: tạo, xoá, chép/chuyển/tải cả kho, công khai, giữ bản cũ, tự xoá file cũ, thùng rác, thông tin. Menu File: nhập từ đường dẫn web, chép cắt dán, link chia sẻ, link tải trực tiếp (tối đa 7 ngày, không gỡ được trước hạn), bản cũ. Menu Công cụ: link đã tạo, khung xem trước (ảnh tới 25 MB, chữ tới 1 MB).
- **Cài đặt kho** (menu Kho): nhãn, công khai theo thư mục, chặn công khai, khoá chỉ cho xem, tự sao sang kho khác, trang web tĩnh, chia sẻ kho cho tài khoản khác, nhật ký, lưu danh sách file ra Excel. Khoá, chặn công khai và trang web cũng có trong Cài đặt của bucket trên web.
  - Trang web ở `/w/<bucket>/`, luôn chạy trong sandbox của trình duyệt nên không đụng được tài khoản người xem.
  - Tự sao chạy mỗi `MIRROR_SECONDS` giây (mặc định 600), không xoá file ở kho nhận. Hai kho nằm cùng máy chủ nên không thay được bản sao lưu ở nơi khác.
- **Dung lượng và file trùng** (menu Kho, Ctrl+Shift+Y), **đổi tên hàng loạt** (chọn nhiều mục rồi F2), **dạng lưới** (F4), **ghim** (Ctrl+Shift+P, dùng chung với trang Tổng quan trên web), **lùi/tới** (Alt+mũi tên hoặc nút cạnh chuột).
- App Kho khoá vào trang đã cho tải nó về và không hiện địa chỉ. Cần đổi: ở hộp đăng nhập bấm F8 (chỉ có tác dụng lâu dài với bản dựng không gắn địa chỉ).
- **Đăng nhập bằng khoá S3**: ở hộp đăng nhập chọn Khoá S3, nhập địa chỉ S3, Access key, Secret key (tên kho không bắt buộc). App nói chuyện thẳng với kho, không cần trang web; Secret key được Windows mã hoá và bị xoá khi đăng xuất, trừ khi chọn Nhớ khoá này trên máy. Các khoá đã nhớ nằm trong nút bánh răng để chuyển qua lại. Các việc cần máy chủ FixNhanh (link có mật khẩu, công khai, chia sẻ kho, tự sao, nhật ký) được ẩn. Mã ở `desktop/windows/kho/S3.cs`.
- File và thư mục cùng tên bị từ chối (web và app), vì MinIO giấu các file trong thư mục đó khỏi danh sách.
- **Nối S3 khác** (Công cụ > Kết nối S3 khác, rồi menu Kho > Sao lưu ra S3 khác, Lấy file từ S3 khác về): máy chủ tự chép, app tắt vẫn chạy. Sao lưu mỗi `BACKUP_SECONDS` giây (mặc định 3600), không xoá ở bên kia. Khoá bí mật được mã hoá bằng khoá suy ra từ `MINIO_ROOT_PASSWORD`; đổi mật khẩu đó thì phải tạo lại kết nối. Chỉ nhận địa chỉ https công khai.
- **Gắn thành ổ đĩa** (menu Kho, Ctrl+M): dùng bộ kết nối ổ mạng WebDAV có sẵn của Windows, không cài driver. App nghe ở `localhost`, đường dẫn có mã bí mật. App phải chạy thì ổ mới dùng được; đóng cửa sổ thì app chạy ngầm cạnh đồng hồ.
  - File lưu vào ổ được giữ ở `%LOCALAPPDATA%\FixNhanhKho\o-dia` rồi gửi lên sau vài giây. Mất mạng hay tắt máy thì lần sau gửi tiếp. Nơi khác đã sửa cùng file thì giữ cả hai bản.
  - Windows mặc định chặn file trên 50 MB; hộp thoại có nút nâng lên 4 GB (cần quyền quản trị, khởi động lại máy). Mở file lớn phải đợi tải trọn file. Thư mục trên khoảng 2.500 file có thể không hiện hết trên ổ, hãy dùng cửa sổ app.
  - Xoá trên ổ không vào Recycle Bin. Không tạo hay xoá kho từ ổ đĩa được.
- **Mở để sửa**: bản tạm nằm trong `%TEMP%\FixNhanhKho`, bấm lưu ở app khác thì tự gửi lên. File trên kho đã bị sửa ở nơi khác thì hỏi trước khi thay. Không mở thẳng file có thể tự chạy.
- **Tự cập nhật** (từ bản 1.9.3): app hỏi `/api/config` của trang đã cho tải nó lúc mở và mỗi 6 giờ, có bản mới thì hiện dải báo trên cùng cửa sổ; tự hỏi bằng Công cụ > Kiểm tra bản mới. Bấm Cập nhật thì app tải file, đối chiếu dung lượng, sha256, tên app và số bản, đóng lại rồi thay và mở lên; hỏng thì trả lại bản cũ. Chỉ tự thay khi trang có https (hoặc chạy ngay trên máy) và app đã cài; còn lại chỉ mở trang tải. Muốn khách nhận bản mới: tăng số ở `kho/Kho.cs` (ba chỗ), dựng lại rồi đưa trang lên.
- Dựng: `node desktop/windows/build.mjs kho`. Kiểm tra: `node --test test/kho.test.js test/khomenu.test.js test/khodrive.test.js test/khomore.test.js` (chỉ trên Windows).

## App Windows trông máy chủ (WSL)

`dist/FixNhanhMayChu.exe`, chỉ dành cho người quản trị nên không cho tải trên web. Cài trên máy Windows đang chạy trang trong WSL. Xem tình trạng từng phần, bật, tắt, khởi động lại, sao lưu ra thư mục Windows, đặt lịch sao lưu, khôi phục, xem nhật ký, cập nhật và nối tên miền bằng `fixnhanh-install.sh`.
**Tự báo và cập nhật**: app hỏi Releases của kho GitHub mỗi 30 phút, báo cạnh đồng hồ và trên web Quản trị (Tổng quan, Máy chủ, chuông, Telegram, ntfy). Bấm Cập nhật ở app hoặc ở web thì app tải `fixnhanh-install.sh` và `FixNhanhMayChu.exe`, đối chiếu sha256, cài trang rồi tự thay chính nó. Kho riêng tư nên cần nhập một lần mã GitHub chỉ đọc (nút Cập nhật > Mã GitHub); mã được Windows mã hoá, không gửi sang web. Hai bên trao đổi qua `data/cap-nhat/` (xem `server/update.js`).
Từ bản 1.4 app có thêm các mục Theo dõi (bộ xử lý, bộ nhớ, mạng, những lần trang bị ngắt), Khách hàng, Sao lưu (danh sách bản lưu, lịch, tự chép sang ổ khác), Công cụ (khám máy chủ, mã QR, đo mạng, dọn Docker). App hỏi trang qua `server/tro-ly.js`; ổ đĩa và RAID hiện trên web ở Quản trị, mục Ổ đĩa, RAID (chỉ xem, tạo RAID làm trong app).

**Điều khiển từ web** (từ bản 1.5; Quản trị > Máy chủ): web chỉ ghi tên việc vào `data/cap-nhat/viec` (sao lưu, đổi lịch, khởi động lại, khám, dọn Docker), app nhận trong khoảng nửa phút và tự biết lệnh phải chạy; web không gửi được câu lệnh. Khôi phục, xoá bản lưu và RAID chỉ làm trong app. **Báo cáo hằng ngày**: Quản trị > Báo về điện thoại, gửi qua Telegram hoặc ntfy, không có email hay tên khách.

**Chống phá** (từ bản 1.6; Quản trị > Chống phá, hoặc mục cùng tên trong app): `server/guard.js` đếm lượt vào theo từng địa chỉ, tự chặn 15 phút tới 1 ngày, báo khi cả trang bị gửi dồn dập. Cổng S3: Caddy ghi `s3.log` vào volume `nhatky`, web đặt file tên là địa chỉ vào `nhatky/chan` để Caddy từ chối. Địa chỉ nội bộ và của quản trị viên không bị tự chặn. Tấn công làm nghẽn đường truyền phải nhờ Cloudflare (Under Attack Mode).

**Web Nhịp VPS** chạy cùng máy: `sudo fixnhanh vps status | start | stop | restart | logs | backup [thư mục] | restore <file> | link | domain [tên miền]`. `link` tạo `PARTNER_TOKEN` và nối kho S3 vào web VPS; `domain` thêm tên miền vào Cloudflare Tunnel đang có. Lịch `fixnhanh auto` chép kèm web này.

**Tunnel, Quản lý máy, Cài đặt** (từ bản 1.7, trong app): `sudo fixnhanh tunnel status | start | stop | restart | add <tên miền> <http://máy:cổng> | remove <tên miền>` đưa thêm web khác ra Internet qua Cloudflare Tunnel đang có; `sudo fixnhanh conf` xem cài đặt, `conf scan on | off` bật tắt quét virus. Email gửi khách đặt trong app, gửi thử được mới lưu.

**Chép file** (từ bản 1.8, trong app): vài phút một lần chép file gửi nhanh và file trong kho của khách ra `<thư mục>\FixNhanh-file` (`Gui-file\<ngày>`, `Khach\<email>\<tên kho>`), bật tắt từng loại. Một chiều, không xoá gì ở đích, bỏ qua file có virus và chờ quét, chừa lại 10 GB trống. Lệnh: `sudo fixnhanh files <thư mục> gui,khach | stop | off`; mã ở `server/chep-ra.js`, sổ file đã chép ở `data/chep-ra.db`. Đang bật thì trang Gửi file báo người gửi rằng quản trị viên có thể giữ một bản.

Ra bản mới: tăng số ở `server/version.json` và `MayChu.cs` cho bằng nhau, `npm run pack`, dựng app, rồi đăng Release thẻ `may-chu-<số>` kèm hai file đó; mỗi dòng `- ` trong ghi chú hiện ở khung báo bản mới.
Thẻ **Tối ưu Windows**: xem app ngốn bộ nhớ và đóng bớt, tắt app tự chạy (đúng công tắc của Task Manager), tắt dịch vụ ít dùng (nhớ kiểu cũ để bật lại), tắt hiệu ứng, dọn file tạm quá 3 ngày, đổ thùng rác, đặt mức bộ nhớ cho WSL. App điều khiển từ xa, diệt virus và WSL được giữ lại.
Thẻ **Ổ đĩa, RAID**: sức khoẻ từng ổ, tạo RAID 0, 1, 5 bằng Storage Spaces của Windows (chỉ nhận ổ hoàn toàn trống, app không xoá phân vùng), báo khi ổ yếu hoặc RAID thiếu ổ, và chuyển cả WSL chứa kho S3 sang ổ khác (`wsl --manage --move`). RAID phần cứng thì tạo trong phần mềm của hãng rồi chuyển kho sang. RAID không thay được sao lưu.
App phải chạy (cạnh đồng hồ) để giữ WSL không tự tắt và máy không tự ngủ; trang hoặc đường Cloudflare hỏng thì app tự bật lại. Thoát app thì mọi thứ đó dừng theo.
Dựng: `node desktop/windows/build.mjs maychu`. Kiểm tra: `node --test test/maychu.test.js test/maychucapnhat.test.js` (cần Windows và Docker). Mã ở `desktop/windows/maychu/`.

## App Windows: chụp màn hình và tự sao lưu

Tải ở mục **App Windows** trên web (`/chup`), hoặc chạy `apps/FixNhanhChup.exe`. App tự cài cho người dùng hiện tại, không cần quyền quản trị; gỡ trong **Cài đặt Windows > Ứng dụng**. Chụp vùng, cửa sổ, toàn màn hình, trang dài; kéo xong thả tay là có nút vẽ, chép, lưu, lấy link tại chỗ; đổi phím tắt; ghim; lấy mã màu; gửi ảnh hoặc file lên mục Gửi file rồi chép link.

- Bản tải từ web tự nhận địa chỉ `APP_URL` của máy chủ. Chạy file gốc trong `apps/` thì địa chỉ mặc định là `http://localhost:8088`, đổi trong Cài đặt của app.
- **Tự sao lưu thư mục**: menu của biểu tượng cạnh đồng hồ. Gửi một chiều file mới và file vừa sửa vào kho của tài khoản, xoá trên máy không xoá trên kho.
  Bỏ qua file ẩn, file tạm, lối tắt thư mục và file OneDrive chưa tải về. Kho do app tạo bật phiên bản, giữ bản cũ 30 ngày.
- File chưa ký số nên Windows SmartScreen có thể cảnh báo. Muốn hết cảnh báo cần mua chứng chỉ ký mã.
- Dựng lại từ mã nguồn `desktop/windows` bằng `npm run windows` (trên Windows, dùng trình biên dịch có sẵn). Chạy kiểm tra: `node desktop/windows/build.mjs --test thu.exe`, rồi `./thu.exe <thư mục trống> <địa chỉ web>`; bài thử cần mục Gửi file đang mở và điều khiển chuột vài giây.

## Trên điện thoại

**Thử trong cùng Wi-Fi.** Chạy hai lệnh dưới, rồi quét mã QR hiện ra. Mọi thiết bị trong mạng sẽ thấy trang đăng nhập; tắt bằng `npm run phone -- off` rồi chạy lại lệnh thứ hai.

```
npm run phone
docker compose up -d
```

**Cài thành app (Android, iPhone, máy tính).** Khi trang đã có HTTPS, bấm **Cài app** trong Menu hoặc mục Tài khoản. App tự cập nhật theo trang.

**App Android (APK).** Mã nguồn ở `mobile/android`. Dựng không cần Android Studio; lệnh này tải bộ công cụ Android của Google:

```
docker build --build-arg SERVER_URL=https://ten-mien-cua-ban --output dist mobile/android
```

Bỏ `SERVER_URL` thì app hỏi địa chỉ ở lần mở đầu. Giữ lại `mobile/android/debug.keystore`: mất file này thì bản mới không cài đè lên bản cũ được. File `dist/fixnhanh-s3.apk` ký bằng khoá thử, đủ để cài trực tiếp; đưa lên Google Play cần khoá ký riêng. HTTP chỉ dùng được với địa chỉ trong mạng nội bộ.

**iPhone, iPad.** Có hai cách:

- **File cài từ trang (`/tai/iphone.mobileconfig`).** Mở trang bằng Safari, bấm **Cài app**, rồi **Tải file cài**. File đặt biểu tượng của trang ra màn hình chính, mở toàn màn hình, không cần tài khoản Apple. iPhone ghi "Chưa xác minh" vì file không có chữ ký số. Trang phải có HTTPS thì dùng được ngoài mạng nội bộ.
- **App riêng (`mobile/ios`, file `.ipa`).** App viết bằng Swift, không dùng trang web. Đăng nhập bằng khoá S3 (nối thẳng tới Long Vân, Amazon, R2, MinIO…, không cần máy chủ này) hoặc tài khoản FixNhanh. Gửi ảnh, video, file; tải về, xem, đổi tên, xoá, tạo liên kết. Đăng nhập bằng tài khoản thì có thêm tổng quan, chia sẻ, access key, nhận file, gói, thông báo và hoạt động như trên trang; phần quản trị vẫn dùng trên web. Việc gửi và tải cần giữ app mở. Apple chỉ cho dựng trên máy Mac: vào mục Actions của kho mã trên GitHub, chọn **App iPhone**, bấm **Run workflow**, xong thì tải `fixnhanh-iphone`. Ra bản mới: tăng `MARKETING_VERSION` trong `mobile/ios/project.yml`, dựng, chép file vào `apps/fixnhanh-s3.ipa`, ghi số bản và ghi chú vào `apps/iphone.json` rồi triển khai lại trang; app sẽ tự báo và cho cập nhật qua SideStore hoặc AltStore. File chưa ký nên iPhone chưa cài thẳng được. Ký bằng Apple ID miễn phí (ví dụ qua Sideloadly) thì dùng được 7 ngày rồi phải ký lại; muốn phát cho khách cần tài khoản Apple Developer trả phí.

**Tự sao lưu ảnh iPhone không cần cài app** (Menu > Sao lưu ảnh iPhone): app Phím tắt gửi ảnh tới `/anh/<mã>`. Liên kết chỉ gửi vào được, ảnh trùng nội dung thì bỏ qua. Nếu đặt sau Cloudflare, mỗi file bị giới hạn theo mức tải lên của gói Cloudflare.

## Trang quản trị

| Mục | Làm được gì |
|---|---|
| Tổng quan | Việc cần xử lý, dung lượng và đăng ký 30 ngày, khách theo gói |
| Khách hàng | Thêm, duyệt, sửa, khoá, xoá, hạn mức riêng, ghi chú nội bộ, thao tác hàng loạt, xuất CSV |
| Lưu trữ | Xem và can thiệp bucket, file, access key, liên kết, hộp nhận file của khách |
| Gửi file | Xem, tìm, mở, xoá file gửi nhanh; chặn IP; đặt giới hạn và ai được gửi |
| Gói | Tạo, sửa gói và duyệt yêu cầu nâng gói |
| Vi phạm, Thông báo, Nhật ký | Xử lý báo cáo, gửi tin cho khách, tra cứu và xuất nhật ký |
| Máy chủ | Ổ đĩa, tình trạng MinIO, đo lại dung lượng, dọn tải lên dở, thử email, tải bản sao lưu |
| Cài đặt | Tên, màu, liên hệ, điều khoản, duyệt đăng ký, chặn đuôi email, bật tắt tính năng, bảo trì |

Quản trị viên mở được file của khách. Mỗi lần mở đều ghi vào nhật ký. Bản sao lưu cơ sở dữ liệu chứa thông tin nhạy cảm, hãy cất nơi an toàn.

## Đưa lên máy chủ Linux bằng Cloudflare Tunnel

Không cần mở cổng, NAT hay IP tĩnh. Tên miền phải nằm trong tài khoản Cloudflare của bạn.

1. Trên máy này chạy `npm run pack` để có `dist/fixnhanh-install.sh`. File đã gồm toàn bộ mã nguồn, không gồm `.env` hay dữ liệu.
2. Chép file sang máy chủ rồi chạy:

```
scp dist/fixnhanh-install.sh root@IP-MAY-CHU:
ssh -t root@IP-MAY-CHU bash fixnhanh-install.sh
```

3. Mở đường dẫn hiện ra, đăng nhập Cloudflare, chọn tên miền. Phần còn lại tự chạy.

Mặc định dùng `cloud.fixcham.cloud` (web) và `s3-cloud.fixcham.cloud` (S3); đổi bằng `--domain` và `--s3-domain`. Nếu tên miền đang trỏ nơi khác, file cài hỏi trước khi chuyển.
Cập nhật: tạo gói mới rồi chạy lại, `.env` và dữ liệu được giữ. Quản lý: `sudo fixnhanh status | logs | restart | stop | start | backup | restore`.

Lưu ý khi đi qua Cloudflare gói miễn phí:
- Mỗi request tối đa 100 MB. Web tự chia nhỏ file; ứng dụng S3 cần bật multipart với phần dưới 100 MB.
- Vài ứng dụng S3 báo `SignatureDoesNotMatch` vì Cloudflare sửa header `Accept-Encoding`. Với rclone, thêm `--s3-use-accept-encoding-gzip=false`.
- Phát nhiều video hoặc file rất lớn có thể vượt điều khoản dịch vụ của Cloudflare.

## Đưa lên máy chủ có IP riêng (Caddy)

1. Trỏ hai tên miền về máy chủ, ví dụ `kho.tenmien.com` (web) và `s3.tenmien.com` (S3).
2. Sửa trong `.env`: `APP_DOMAIN`, `S3_DOMAIN`, `APP_URL=https://kho...`, `S3_PUBLIC_URL=https://s3...`, `TRUST_PROXY=1`, `ADMIN_EMAIL`.
3. Chạy `docker compose --profile https up -d --build`. Caddy tự xin chứng chỉ HTTPS.

Hai địa chỉ phải là hai tên miền khác nhau: file người dùng tải lên không được chạy chung tên miền với trang đăng nhập.
Nên bật SMTP trước khi mở đăng ký rộng rãi, để mỗi tài khoản phải có email thật.

## Hoạt động thế nào

- Trình duyệt và ứng dụng truyền file **thẳng tới MinIO**. Web chỉ ký URL, nên không nghẽn băng thông ở backend.
- Mỗi access key là một user MinIO riêng, có policy chỉ mở đúng các bucket của chủ.
- Dung lượng được đo lại sau mỗi thao tác trên web và định kỳ mỗi `USAGE_SCAN_SECONDS`. Hết hạn mức thì key mất quyền ghi.
  Dữ liệu ghi bằng key giữa hai lần đo có thể vượt hạn mức; giảm số giây này nếu cần chặt hơn.
- Phiên bản cũ và file trong thùng rác vẫn tính vào dung lượng.
- Khoá tài khoản thì key, bucket công khai và liên kết chia sẻ ngừng ngay. Liên kết S3 đã ký trước đó còn sống tới khi hết hạn (tối đa 7 ngày).

- Hộp nhận file: người gửi không cần tài khoản, file tính vào dung lượng của chủ hộp. Tên file được thêm mã ngắn nên không ghi đè được file cũ.
- Nhập từ URL: máy chủ tự tải nên mọi địa chỉ nội bộ và cổng lạ đều bị chặn. Biến `IMPORT_ALLOW_PRIVATE` chỉ dành cho test, đừng bật trên máy chủ thật.

## Về MinIO

MinIO đã ngừng phát triển bản cộng đồng và không còn phát hành image. `deploy/minio/Dockerfile` build bản cuối
(2025-10-15) từ mã nguồn. Sẽ không có bản vá bảo mật mới từ MinIO, nên hãy theo dõi và cân nhắc bản fork còn được bảo trì.

## Báo về điện thoại

Quản trị → Báo về điện thoại: nối bot Telegram, hoặc app ntfy khi mạng chặn Telegram. Báo khi có khách mới, xin nâng gói, vi phạm,
virus, ổ đĩa quá 80/90/95%, sao lưu tự động lỗi, quản trị viên đăng nhập từ nơi mới. Web tắt hẳn thì không tự báo được.

## Bucket công khai

Qua hai file Caddy trong `deploy/`, chỉ ảnh, video, âm thanh, PDF, JSON và chữ thường mở được ngay trong trình duyệt. HTML, SVG và loại khác luôn tải về,
nên kho không dùng để chạy trang web; đổi lại không ai dựng trang lừa đảo dưới tên miền của bạn được.

## Sao lưu

Trên máy Linux cài bằng `fixnhanh-install.sh`:

```bash
sudo fixnhanh backup                 # lưu vào /var/backups/fixnhanh
sudo fixnhanh backup /mnt/o-cung     # hoặc nơi khác
sudo fixnhanh auto on 03:00 7        # tự sao lưu 3 giờ sáng (giờ Việt Nam) mỗi ngày, giữ 7 bản; tắt: auto off
sudo fixnhanh restore /var/backups/fixnhanh/fixnhanh-20261225-020000.tar.gz
```

Mỗi bản gồm file của khách, tài khoản, `.env` và khoá Cloudflare Tunnel. Web dừng trong lúc chép. Khôi phục kiểm tra bản lưu
trước, và trả lại dữ liệu cũ nếu bản đó không chạy được. Khôi phục cần chỗ trống bằng cỡ dữ liệu trong bản lưu. Chuyển sang máy mới: cài như bình thường, rồi chạy `restore`.
Bản lưu chứa mật khẩu và dữ liệu khách: chép ra khỏi máy chủ và cất kỹ. Bản tự động nằm trong `/var/backups/fixnhanh/tu-dong` và tự dọn; bản bạn tự lưu thì không.

Tự dựng bằng Docker thì giữ cả hai volume `s3-fixnhanh_minio` (file) và `s3-fixnhanh_app` (tài khoản), cùng file `.env`.

## Kiểm thử

`npm test` tự dựng một MinIO tạm bằng Docker, chạy web với dữ liệu tạm rồi dọn sạch. Không đụng dữ liệu thật.
