# Quy tắc vận hành website

## Nguồn phát phim
- Ưu tiên nhúng YouTube, sau đó Facebook. Chỉ tải lên Cloudflare R2 khi không tìm được nguồn YouTube hoặc Facebook phù hợp có thể nhúng và phát thực tế trên website.
- Kiểm tra trình phát trên website; bản xem trước chạy trong Facebook chưa chứng minh nhúng bên ngoài được phép.
- Dùng tập đầy đủ đúng số tập, không thay bằng video review, kể truyện hay trailer có tiêu đề giống tập phim.
- Trailer mới nhất luôn bằng tập phim mới nhất + 1.

## Sao lưu
- Sao lưu trước khi sửa vào `D:\My Website\MUCTHANKY\Backup`, đánh số tăng dần và chỉ giữ 5 bản gần nhất.

## Giao diện danh sách
- Mọi danh sách khi xây dựng hoặc chỉnh sửa đều phải có ô tìm kiếm và phân trang, theo mẫu các danh sách trên Mục Thần Ký hiện tại (phim, truyện, bình luận, quản trị).
- Đồng bộ cụm điều khiển: tìm kiếm, sắp xếp tăng/giảm, bộ lọc phân loại khi có danh mục, lựa chọn số mục mỗi trang, thông báo số mục đang hiển thị/tổng số mục và trang hiện tại/tổng số trang.
- Tìm kiếm, lọc và sắp xếp áp dụng trên toàn bộ dữ liệu; khi đổi tìm kiếm, bộ lọc hoặc số mục mỗi trang thì trở về trang đầu. Phân trang theo kết quả sau lọc.
- Giữ thiết kế, cỡ chữ và hành vi nhất quán giữa máy tính, điện thoại, giao diện sáng và tối; chỉ đổi màu phù hợp với từng giao diện.

## Build và xuất bản
- Website đã build nằm ngay thư mục gốc dự án: index.html, assets, phim, truyen… Không dùng dist làm website.
- Trước khi sửa/build phải đồng bộ bản mới nhất và giữ các thay đổi cục bộ. Thư mục chính: D:\My Website\MUCTHANKY\mucthanky\mucthanky.
- BUILD.cmd chạy npm run build trên PC; prebuild sao lưu và giữ tối đa 5 bản website được đánh số. Sửa nguồn ở src/public/scripts rồi build lại.
- Commit và push cả mã nguồn lẫn các file website trong .site-files.json. Không chạy build nội dung trên Cloudflare.
- Cloudflare chỉ chạy node scripts/prepare-pages.mjs để đóng gói các file đã build; output .pages-upload. Giữ Pages Functions và các binding hiện có.
