# mucthanky.com

Website bách khoa Mục Thần Ký, tối ưu cho Cloudflare Pages: nhánh phim và truyện, hồ sơ nhân vật, ảnh/video, vật phẩm, cảnh giới, lịch chiếu Bilibili, tìm kiếm, giao diện sáng/tối và thiết kế co giãn cho điện thoại.

## Build trên máy tính và đưa lên website

Thư mục dự án này cũng chính là website: index.html, assets, phim, truyen, bach-khoa… nằm ngay tại đây, không nằm trong dist.

1. Bấm đúp **BUILD.cmd** để chạy npm run build trên PC (cần Node.js 20 trở lên).
2. Mỗi lần build sẽ sao lưu trước vào D:\My Website\MUCTHANKY\Backup, giữ 5 bản sao lưu website gần nhất.
3. Chạy npm run dev, mở http://127.0.0.1:4321 để xem thử đúng website ở thư mục gốc.
4. Commit và push mã nguồn **cùng các file website đã build** lên GitHub. Cloudflare đưa đúng bản này lên, không chạy lại trình sinh trang.

Nội dung nguồn nằm trong src/data, mẫu trang trong src/templates, CSS/JS nguồn trong public/assets. Sửa nguồn rồi bấm BUILD.cmd. Có thể kiểm tra hoặc sửa trực tiếp file website ở thư mục gốc trước khi push; lần build sau sẽ tạo lại những file này từ nguồn.

public/config.json giữ khóa Turnstile công khai để bản build trên PC hoạt động giống bản thật. Các khóa bí mật và mật khẩu backend vẫn chỉ nằm trong Cloudflare; không đưa chúng vào file này.

Cấu hình Cloudflare Pages:

- Framework preset: None
- Build command: node scripts/prepare-pages.mjs
- Build output directory: .pages-upload
- Root directory: để trống (gốc repository)
- Production branch: main

Lệnh trên Cloudflare **chỉ sao chép các file website đã build sẵn** theo .site-files.json sang vùng tải lên. Nó không chạy npm run build, không sinh HTML và không thay đổi dữ liệu. Phần mã nguồn, bản sao lưu và file cấu hình riêng không được đưa ra làm tài nguyên công khai. Pages Functions vẫn cung cấp API/bình luận/tài khoản như trước.

Đừng sửa .site-files.json bằng tay. Khi thêm trang hoặc tài nguyên mới, cập nhật nguồn rồi build để danh sách file được tạo đúng. Không chạy build hoặc push một bản nguồn cũ từ worktree khác đè lên thư mục chính này.

Các bước cấu hình dịch vụ đăng nhập và bình luận xem trong [README-backend.md](README-backend.md).

## Nội dung

Nguồn dữ liệu chính:

- `src/data/lore.json` — hồ sơ bách khoa nền
- `src/data/character-details.json` — hồ sơ nhân vật, tên gọi, gallery và video
- `src/data/world-details.json` — vật dụng, phương tiện, vũ khí và hồ sơ mở rộng
- `src/data/media.json` — hình ảnh và nguồn ghi công
- `src/data/episode-schedule.json` — lịch tĩnh dự phòng; Pages Function đọc trực tiếp lịch Bilibili và cache khoảng một giờ
- `src/data/novel-chapters.json` — mục lục và nội dung trang đọc tại `/truyen/`

### Bổ sung chương truyện

Trang Truyện hiện có 1.492 chương toàn văn trong `src/data/novel-chapters.json`, mỗi chương có trang đọc riêng. Dữ liệu được nhập theo quyền xuất bản bạn đã xác nhận. Trang nguồn ghi 1.498 chương ở phần giới thiệu nhưng danh sách chương công khai hiện có từ 1 đến 1.492.

Để đồng bộ lại dữ liệu khi bạn vẫn có quyền truy cập và xuất bản, chạy `npm run import:novel`; lệnh này tải lại danh sách và nội dung từ Vivutruyen, sau đó thay thế `src/data/novel-chapters.json`. Mỗi mục có `number`, `title`, `kind`, `content`, `related` và `source`. Nếu tự bổ sung chương, chỉ thêm nội dung mà website có quyền xuất bản. Với mục tóm lược, dùng `kind: "summary"` và điền `summary`; trang đọc sẽ ghi rõ đó không phải toàn văn. Sau khi cập nhật dữ liệu, đẩy mã nguồn lên GitHub để Cloudflare Pages dựng lại website.

Ảnh nhân vật và hình phim có link nguồn ngay trên hồ sơ. Minh họa khái niệm được ghi rõ là minh họa, không giả làm ảnh chính thức. Favicon là minh họa vector ngọc bội chữ 秦. Tác phẩm, logo và ảnh phim thuộc chủ sở hữu tương ứng.

## Triển khai tính năng cộng đồng và tự cập nhật

Lịch tập tự cập nhật qua Pages Function, không cần D1/Worker riêng. Để mở tài khoản Google và bình luận chung, cần cấu hình D1, Google OAuth và Turnstile theo [README-backend.md](README-backend.md).

Quyền phát hành theo khu vực do Bilibili quyết định. Nút Vietsub mở truy vấn Google đúng cụm từ yêu cầu, không phát phim trên website.


## Video Facebook cho các tập phim

Cấu hình tại `public/assets/episode-videos.json`:
- `defaultVideo`: nguồn chung cho mọi tập hiện có và tương lai chưa có nguồn riêng (hiện dùng video tập 106 theo yêu cầu).
- `episodes`: map số tập sang link Facebook công khai hoặc URL plugins/video.php, ví dụ `"107": "https://www.facebook.com/reel/VIDEO_ID/"`. Các tập 01–107 hiện có cấu hình riêng với video Facebook tương ứng. Khi có mã nhúng, thay đúng khóa số tập bằng URL src của iframe hoặc link video Facebook.
- `trailerVideo`: nguồn riêng cho `/phim/trailer/`, hiện là trailer tập 108. Thay mục này khi có mã nhúng trailer.
- `trailerEpisode`: số tập của trailer, hiện là 108, hiển thị độc lập với số tập mới nhất.
- `latestEpisode`: số tập mới nhất hiển thị trong danh sách.

Sau khi đổi cấu hình, chạy `npm run build`, commit/push để Cloudflare triển khai. Các URL tập tương lai vẫn sử dụng trang mẫu chung và cùng cấu hình Facebook; không phụ thuộc playlist YouTube.
