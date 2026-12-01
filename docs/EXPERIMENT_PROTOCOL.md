# Quy trình thực nghiệm

Đề tài: *Hệ thống quản lý yêu cầu dịch vụ tích hợp AI hỗ trợ phân loại và truy xuất tri thức của đơn vị vận hành chuỗi căn hộ cho thuê.*

Tài liệu này định nghĩa cách đánh giá các thành phần AI và hiệu quả nghiệp vụ, kèm kết quả đã đo được. Mục 4.1 đến 4.4 dùng dữ liệu mô phỏng (đo đến ngày 2026-11-18), chỉ để kiểm tra pipeline và so sánh tương đối giữa các phương pháp. Mục 4.5 (cập nhật 2026-12-01) dùng 721 tin nhắn do 82 người thật viết theo thẻ tình huống; đây là kết quả đưa vào báo cáo. Không diễn giải mục tiêu thành kết quả đã đạt.

## 1. Phạm vi "yêu cầu dịch vụ"

Yêu cầu dịch vụ gồm phản ánh của người thuê (gửi qua cổng, mã QR trong căn) và yêu cầu do nhân viên tiếp nhận hộ (điện thoại, email, quầy lễ tân). Tất cả đi vào một hàng đợi, ghi kênh tiếp nhận, và được bộ phận phụ trách xử lý nội bộ. Sáu nhóm dịch vụ và bộ phận phụ trách:

**Đối chiếu với tên đề tài.** Tên đề tài dùng cụm "yêu cầu hỗ trợ/dịch vụ của đơn vị". Trong đơn vị vận hành căn hộ, phần lớn yêu cầu đến từ người thuê và được các bộ phận nội bộ (kỹ thuật, an ninh, chăm sóc cư dân, buồng phòng) tiếp nhận, phân loại, giao việc và xử lý. Vì vậy "yêu cầu dịch vụ" ở đây là mọi yêu cầu đi vào hàng đợi của đơn vị, kể cả yêu cầu nhân viên tạo hộ hoặc tự tạo (ví dụ lễ tân ghi nhận sự cố khu chung, buồng phòng báo hỏng thiết bị khi dọn căn) với kênh `counter`/`phone`/`email`. Luồng xử lý, phân quyền, SLA và AI giống nhau cho mọi nguồn; không có luồng riêng cho yêu cầu giữa hai bộ phận nội bộ không liên quan đến căn hộ (ví dụ mua sắm, nhân sự). Định nghĩa này cần đưa vào chương 1 của báo cáo.

| Nhãn | Nhóm dịch vụ | Bộ phận |
|---|---|---|
| `water` | Cấp thoát nước: nước yếu/mất nước, rò rỉ, tắc nghẽn, thấm dột | Kỹ thuật điện nước |
| `electrical` | Điện: mất điện, aptomat, ổ cắm, đèn, dây điện | Kỹ thuật điện nước |
| `internet` | Internet: Wi-Fi, mạng dây, modem, mạng diện rộng | Công nghệ thông tin |
| `appliances` | Thiết bị trong căn: điều hòa, bình nóng lạnh, máy giặt, tủ lạnh, bếp | Kỹ thuật điện lạnh |
| `access_security` | Ra vào và an ninh: thẻ, khóa, người lạ, cửa thoát hiểm, camera | An ninh |
| `general_support` | Hỗ trợ chung: hỏi thủ tục, lịch hẹn, tiếng ồn, vệ sinh, thang máy, nội thất | Chăm sóc cư dân |

## 2. Câu hỏi nghiên cứu

1. Mô hình phân loại có gán đúng nhóm dịch vụ tốt hơn luật từ khóa (phương án dự phòng hiện có) không?
2. Truy xuất kho tri thức có đưa đúng quy trình vào top kết quả, và có biết từ chối khi kho không có căn cứ không?
3. Gợi ý mức ưu tiên có nhận ra các ca khẩn cấp không (lỗi bỏ sót nguy hiểm hơn lỗi xếp dư)?
4. Gợi ý phản ánh liên quan có giúp phát hiện sự cố chung mà không liên kết nhầm không?
5. Với gợi ý AI, nhân viên có xử lý nhanh hơn và thống nhất hơn so với làm thủ công không?

## 3. Dữ liệu

| Bộ | Kích thước | Nguồn | Vai trò |
|---|---|---|---|
| `apps/ai/data/rental_core.json` | 60 câu (10/nhãn) | Nhóm tự viết | Huấn luyện |
| `apps/ai/data/rental_train_extra.json` | 240 câu (40/nhãn) | Trợ lý AI (Claude) soạn, có ghi nguồn trong tệp | Huấn luyện |
| `apps/ai/tests/fixtures/evaluation_sample.csv` | 60 câu (10/nhãn) | Viết riêng, kiểm tra không trùng tập huấn luyện | Kiểm tra mô phỏng |
| `docs/study/private/` (không đưa lên Git) | 721 tin nhắn của 82 người viết | **Người thật viết** qua 4 phiên bản form (26–28/11/2026) | Chia theo người viết: 49 người cho tập kiểm tra, 33 người cho tập dev |
| ↳ tập kiểm tra | 120 câu (tối đa 4 câu mỗi thẻ) | Hai người gán nhãn độc lập, thống nhất 17 câu bất đồng | Kiểm tra cuối, chỉ chạy một lần sau khi khóa mô hình và luật |
| ↳ tập dev | 264 câu trả lời theo thẻ | Nhãn suy từ thẻ tình huống (nhóm theo bảng thẻ, ưu tiên đặt một lần mỗi thẻ theo hướng dẫn) | Huấn luyện bổ sung và chỉnh luật ưu tiên |
| `apps/ai/data/rental_knowledge.json` | 28 quy trình | Quy trình mô phỏng do nhóm soạn | Kho tri thức |
| `apps/ai/data/rental_retrieval_dev.csv` | 28 có đáp án + 8 ngoài phạm vi | Viết riêng | Chỉ dùng để hiệu chỉnh ngưỡng |
| `apps/ai/data/rental_retrieval_questions.csv` | 52 có đáp án + 12 ngoài phạm vi | Viết riêng, khóa trước khi hiệu chỉnh | Kiểm tra truy xuất |
| `apps/api/src/evaluation/priority_scenarios.json` | 60 tình huống | Trợ lý AI soạn theo định nghĩa ưu tiên | Kiểm tra gợi ý ưu tiên |
| `apps/ai/tests/fixtures/rental_related_scenarios.json` | 7 kịch bản | Nhóm tự viết | Kiểm tra gợi ý liên quan |

Rủi ro chính: tập huấn luyện và tập kiểm tra mô phỏng do cùng nhóm/công cụ viết nên có "giọng văn" giống nhau, làm điểm cao hơn thực tế. Vì vậy kết quả cuối phải lấy trên tập do người thật viết (mục 6). Dữ liệu thật của người thuê, nếu có, phải được ẩn danh bằng `python -m apps.ai.prepare_caseflow_dataset` và chia theo thời gian hoặc theo người gửi, không chia ngẫu nhiên các câu của cùng một hồ sơ.

## 4. Thí nghiệm và kết quả hiện có

Tái lập: `npm run evaluate:ai`, `npm run evaluate:retrieval`, `npm run evaluate:priority`, `python -m apps.ai.evaluate_related`. Báo cáo ghi tại `artifacts/ai-evaluation/`.

### 4.1 Phân loại nhóm dịch vụ (60 câu kiểm tra mô phỏng, huấn luyện 300 câu)

| Mô hình | Accuracy | Macro-F1 | Recall thấp nhất của một nhãn | Thời gian/câu |
|---|---|---|---|---|
| Đoán nhãn phổ biến nhất | 0,17 | 0,05 | 0,00 | <0,01 ms |
| Luật từ khóa (phương án dự phòng của API) | 0,53 | 0,54 | 0,10 | <0,01 ms |
| TF-IDF từ + SVM | 0,92 | 0,92 | 0,80 | 0,04 ms |
| TF-IDF từ + Logistic Regression | 0,93 | 0,93 | 0,80 | 0,03 ms |
| TF-IDF ký tự + Logistic Regression | 0,93 | 0,93 | 0,80 | 0,04 ms |
| **TF-IDF lai (từ + ký tự) + LR — mô hình đang dùng** | **0,95** | **0,95** | 0,80 | 0,11 ms |

Ảnh hưởng kích thước dữ liệu (mô hình lai, cùng tập kiểm tra): 60 câu → macro-F1 0,80; 180 câu → 0,92; 300 câu → 0,95.

Chỉ số chính là macro-F1 vì dữ liệu nghiệp vụ thật thường lệch nhãn. PhoBERT hoặc sentence-transformer tiếng Việt là bước so sánh tiếp theo khi có tập kiểm tra thật và đủ tài nguyên (mô hình cần 0,5–1,5 GB).

### 4.2 Truy xuất kho tri thức (28 quy trình)

Ngưỡng điểm tối thiểu để coi một đoạn là căn cứ được chọn **chỉ trên bộ dev** (0,15; trước đây 0,03), sau đó đánh giá một lần trên bộ kiểm tra:

| Ngưỡng | Hit@1 | Hit@3 | Recall@5 | MRR | Từ chối đúng câu ngoài phạm vi |
|---|---|---|---|---|---|
| 0,03 (cũ) | 0,77 | 0,88 | 0,90 | 0,83 | 0,00 |
| 0,15 | 0,77 | 0,85 | 0,85 | 0,80 | 0,75 |
| **0,15 + chủ đề ngoài phạm vi (hiện tại)** | **0,77** | **0,85** | **0,85** | **0,80** | **1,00\*** |

\*Bổ sung ngày 19/11/2026: thêm 6 "chủ đề ngoài phạm vi" (thanh toán, hợp đồng, gửi xe, tiện ích, nội quy, giờ làm việc — `apps/ai/data/out_of_scope_topics.json`). Khi câu hỏi gần một chủ đề này hơn mọi quy trình, dịch vụ từ chối và chuyển ban quản lý. Cách làm và biên được chọn trên bộ dev (từ chối đúng 0,38 → 0,88, Hit@1 giữ 0,82). **Lưu ý trung thực:** bản sửa được làm sau khi đã thấy 3 câu bị trả nhầm trên bộ kiểm tra, nên con số 1,00 không còn là đánh giá mù; con số đưa vào báo cáo phải lấy từ tập câu hỏi mới do người thật viết.

Ngưỡng mới đánh đổi một chút độ bao phủ để không trích dẫn tài liệu không liên quan khi kho thiếu căn cứ. Giới hạn: tìm kiếm theo từ (TF-IDF) nhầm khi câu hỏi dùng từ đồng nghĩa hoặc không dấu trùng âm (ví dụ "do" trong "đỗ xe" và "chế độ"); cải tiến kế tiếp là embedding tiếng Việt hoặc kết hợp BM25 + embedding, đánh giá lại trên cùng bộ kiểm tra.

### 4.3 Gợi ý mức ưu tiên (60 tình huống)

Gợi ý ưu tiên là **bộ luật giải thích được** (tín hiệu nguy hiểm, mất dịch vụ thiết yếu, nhiều căn bị ảnh hưởng, rò rỉ, an ninh, số phản ánh tương tự đang mở), không phải mô hình học máy, vì chưa có nhãn ưu tiên thật.

| Accuracy | Macro-F1 | Recall khẩn cấp | Precision khẩn cấp | Xếp thấp hơn thực tế | Xếp cao hơn thực tế |
|---|---|---|---|---|---|
| 0,83 | 0,84 | 0,79 (11/14) | 1,00 | 12% | 5% |

Bảng trên là kết quả của bộ luật ban đầu. Ba ca khẩn cấp bị bỏ sót: trần nứt võng diễn đạt theo thứ tự "trần … nứt", "cạy cửa", và "khói" viết không dấu. **Ngày 28/11/2026 luật đã được sửa sau khi xem ba lỗi này**, nên bộ 60 tình huống không còn là đánh giá mù cho các phiên bản luật sau đó (bản hiện tại đạt 0,92 / recall khẩn cấp 1,00 trên bộ này). Kết quả độc lập của luật nằm ở mục 4.5.

### 4.5 Kết quả trên tin nhắn do người thật viết (cập nhật 2026-12-01)

**Thu thập.** 82 người viết theo 30 thẻ tình huống, chia 4 phiên bản form (A 22, B 19, C 21, D 20 người), mỗi phiên bản 8 thẻ và 2 câu tự do. 21/82 người (16/120 câu kiểm tra, 112/264 câu dev) do nhóm nhập hộ từ câu trả lời thu qua kênh khác; các dòng này được đánh dấu `bulk_entry` và giữ bản gốc để đối chứng. Tập kiểm tra và tập dev tách theo người viết (seed 20261128) nhưng dùng chung 30 thẻ.

**Đồng thuận nhãn (120 câu, hai người độc lập).**

| Nhãn | Tỷ lệ trùng | Cohen's kappa |
|---|---|---|
| Nhóm dịch vụ | 85,8% (103/120) | 0,83 |
| Mức ưu tiên | 100% (120/120) | 1,00 |

17 câu bất đồng về nhóm (chủ yếu điều hòa chảy nước, bình nóng lạnh rò điện, đèn hành lang, đổi mật khẩu Wi-Fi) được hai người thống nhất; quy tắc chốt được ghi vào hướng dẫn gán nhãn. Mức trùng 100% về ưu tiên là bất thường với thang 4 mức; hai người xác nhận đã gán độc lập theo cùng một hướng dẫn có nhiều ví dụ cụ thể.

**Phân loại nhóm dịch vụ (120 câu kiểm tra, nhãn đã thống nhất).**

| Mô hình | Huấn luyện | Accuracy | Macro-F1 | Recall thấp nhất |
|---|---|---|---|---|
| Đoán nhãn phổ biến nhất | 300 câu soạn sẵn | 0,17 | 0,05 | 0,00 |
| Luật từ khóa | không học | 0,53 | 0,53 | 0,20 (internet) |
| **TF-IDF lai + LR** | 300 câu soạn sẵn | **0,84** | **0,84** | 0,60 (appliances) |
| TF-IDF lai + LR | 300 câu + 264 câu dev | 0,98 | 0,98 | 0,95 (appliances) |
| TF-IDF lai + LR, bỏ thẻ đang kiểm tra khỏi dữ liệu dev | 300 câu + dev của 29 thẻ còn lại | 0,83 | 0,82 | |

Dòng 0,98 cao vì tập dev và tập kiểm tra dùng chung thẻ tình huống: mô hình đã thấy đúng loại sự cố, chỉ khác người viết. Khi bỏ dữ liệu dev của thẻ đang kiểm tra (đánh giá lần lượt từng thẻ), thêm dữ liệu thật không cải thiện (0,83 so với 0,84). Kết luận: dữ liệu thật giúp nhận ra cách diễn đạt khác của sự cố đã biết, nhưng chưa chứng minh được khả năng tổng quát sang loại sự cố mới. Con số nên báo cáo làm kết quả chính là 0,84.

**Gợi ý mức ưu tiên (120 câu kiểm tra).**

| Phiên bản luật | Accuracy | Macro-F1 | Recall khẩn cấp | Precision khẩn cấp | Xếp thấp hơn | Xếp cao hơn |
|---|---|---|---|---|---|---|
| Trước khi chỉnh trên dev (28/11) | 0,61 | 0,55 | 0,75 (24/32) | 0,96 | 34% | 5% |
| **Sau khi chỉnh trên dev (01/12)** | **0,85** | **0,87** | **1,00 (32/32)** | **1,00** | 13% | 3% |

Luật được chỉnh chỉ dựa trên lỗi ở tập dev (264 câu; dev từ 0,59 lên 0,95), khóa lại cùng bộ kiểm thử đơn vị, rồi chạy trên tập kiểm tra đúng một lần. Lưu ý trung thực: nhóm đã xem danh sách lỗi của bản luật cũ trên tập kiểm tra trước khi chỉnh, và tập dev dùng chung thẻ với tập kiểm tra, nên mức tăng này phản ánh cách diễn đạt của 30 tình huống đã biết. Luật bổ sung: kẹt thang máy và người lạ bám theo (khẩn cấp); không có giọt nước, cầu dao ngắt, mất mạng hoàn toàn, khóa số hết pin, thẻ từ không quẹt được, bồn cầu sắp tràn, rò nước dưới bồn rửa, điều hòa chảy nước xuống tường (cao); tiếng ồn và rác tồn đọng (bình thường); hỏi thủ tục, đổi mật khẩu Wi-Fi (thấp). Đồng thời bỏ các khớp nhầm "bị chảy" (nước) thành "bị cháy" và "an toàn cháy nổ".

Sau buổi rà soát trước bảo vệ (01/12), luật được sửa thêm cho các ca ngoài cả hai tập dữ liệu: "cả phòng cháy rồi" bị bỏ sót vì luật loại trừ cụm "phòng cháy"; báo cháy viết không dấu ("o dien bi chay"); nút thang máy bị kẹt bị hiểu là người mắc kẹt; báo cháy kèm "báo động giả" xếp mức cao thay vì khẩn cấp. Các ca này có kiểm thử đơn vị riêng. Chạy lại sau khi sửa: tập kiểm tra giữ nguyên 0,85 / recall khẩn cấp 1,00, bộ 60 tình huống giữ 0,92, tập dev 0,95.

18 lỗi còn lại: 8 câu tiếng ồn và rác tồn đọng mà người gán nhãn chọn `high` trong khi hướng dẫn xếp `normal`; còn lại là các ca mất nước, mất mạng, bồn cầu tắc diễn đạt chưa được luật bao phủ. Kết quả lưu ở `docs/study/private/eval/`.

### 4.4 Gợi ý phản ánh liên quan (7 kịch bản)

| Phương pháp | Precision | Recall | F1 |
|---|---|---|---|
| Chỉ lọc cùng cơ sở + 48 giờ | 0,43 | 1,00 | 0,60 |
| `hashing-char-context-v1` (văn bản + cùng thiết bị/căn) | 0,67 | 0,67 | 0,67 |

Bộ quá nhỏ để kết luận; ngưỡng 0,5 chưa hiệu chỉnh. Cần mở rộng lên ít nhất 30 kịch bản, chia theo kịch bản gốc, chọn ngưỡng trên tập validation riêng.

## 5. Tiêu chí nghiệm thu đề xuất

| Thành phần | Tiêu chí | Hiện trạng |
|---|---|---|
| Phân loại | Macro-F1 trên tập người thật viết cao hơn luật từ khóa; không nhãn nào có recall dưới 0,70 | Tập thật: 0,84 so với 0,53, **đạt** phần so sánh; recall thấp nhất 0,60 (appliances), **chưa đạt** ngưỡng 0,70 với mô hình chỉ học dữ liệu soạn sẵn |
| Truy xuất | Hit@3 ≥ 0,80 và từ chối đúng ≥ 0,70 trên bộ câu hỏi khóa | 0,85 và 0,75 (bộ mô phỏng, trước khi thêm chủ đề ngoài phạm vi) |
| Ưu tiên | Recall khẩn cấp ≥ 0,95 | Tập thật: 1,00 sau khi chỉnh trên dev (0,75 trước đó); xem lưu ý ở mục 4.5 |
| Liên quan | F1 ≥ 0,80 trên ≥ 30 kịch bản | Chưa đủ kịch bản |
| Đồng thuận nhãn | Cohen's kappa ≥ 0,61 | Nhóm 0,83; ưu tiên 1,00, **đạt** |
| Nghiệp vụ | Thời gian trung vị giảm khi có gợi ý AI mà độ đúng không giảm (Wilcoxon cặp) | Chưa đo |
| Khả dụng | SUS ≥ 68, không có lỗi chặn tác vụ chính | Chưa đo |

## 6. Phần cần người thật thực hiện

Bộ công cụ và mẫu biểu ở `docs/study/` (`README.md` hướng dẫn chi tiết):

1. **Gán nhãn độc lập** tập kiểm tra bởi hai người → `python -m apps.ai.analyze_study agreement …` (kappa, danh sách bất đồng). Đã làm với 120 câu, xem mục 4.5.
2. **Tập kiểm tra do người thật viết** → `python apps/ai/evaluate.py --dataset … --output …`, thêm `--extra-train <csv>` để huấn luyện bổ sung bằng tập dev. Đã làm với 82 người viết, xem mục 4.5.
3. **Thử nghiệm có/không gợi ý AI** với 5–8 người đóng vai điều phối, đối trọng thứ tự → `python -m apps.ai.analyze_study timing …` (trung vị, IQR, Wilcoxon cặp).
4. **Bảng hỏi SUS** sau buổi thử → `python -m apps.ai.analyze_study sus …`.

Mọi báo cáo ghi phiên bản dữ liệu, mã nguồn (commit), ngày chạy và nêu rõ dữ liệu nào là mô phỏng. Không điền số giả cho các mục chưa đo.

## 7. Hạn chế đã biết (đưa vào báo cáo)

- **Dữ liệu huấn luyện:** 240/300 câu huấn luyện do trợ lý AI soạn. Trên tập mô phỏng mô hình đạt 0,95, trên tin nhắn người thật viết còn 0,84; chênh lệch này cho thấy tập mô phỏng có giọng văn gần tập huấn luyện.
- **Tin nhắn người thật viết dựa trên 30 thẻ tình huống**, không phải yêu cầu phát sinh tự nhiên trong vận hành. Tập dev và tập kiểm tra tách theo người viết nhưng dùng chung thẻ, nên kết quả chưa đo khả năng xử lý loại sự cố chưa có trong thẻ.
- **Nhập hộ:** 21/82 người viết (16/120 câu kiểm tra) do nhóm nhập hộ từ câu trả lời thu qua kênh khác. Mức đồng thuận của nhóm này (87,5%) tương đương nhóm tự gửi form (85,6%).
- **Nhãn dev suy từ thẻ**, không do người gán từng câu. Trên tập kiểm tra, cách gán theo thẻ khớp nhãn của người gán 119/120 câu về nhóm và 108/120 câu về ưu tiên.
- **Gợi ý mức ưu tiên** là bộ luật giải thích được, không phải mô hình học máy. Luật đã được chỉnh hai lần sau khi xem lỗi (lần 1 trên bộ 60 tình huống, lần 2 trên tập dev); tập kiểm tra 120 câu chỉ được chạy một lần sau lần chỉnh thứ hai, nhưng nhóm đã xem lỗi của bản cũ trên tập này. Cần một bộ tin nhắn mới, có loại sự cố ngoài 30 thẻ, để đánh giá mù lại.
- **Đồng thuận ưu tiên 100%** giữa hai người gán là bất thường; nên lặp lại với người gán thứ ba nếu có điều kiện.
- **Dự báo nguy cơ trễ SLA** (`apps/ai/models/sla_predictor.py`) học trên nhãn tổng hợp, chỉ là thử nghiệm: giao diện ghi "rủi ro (ước tính)", không đưa vào kết quả. Hạn xử lý thực tế do SLA theo giờ làm việc quyết định.
- **Gợi ý phản ánh liên quan** mới có 7 kịch bản; F1 0,67 chưa đủ để kết luận.
- **Truy xuất tri thức:** ngày 20/11/2026 kiểm tra lại trên dữ liệu Atlas (28 quy trình đã công bố, chỉ đọc), cả đường dịch vụ AI và đường dự phòng đều trả trích dẫn đúng chủ đề cho các câu thử; hiện tượng "0 trích dẫn" ghi ngày 18/11 không còn tái hiện. Chưa kiểm tra lại trên bản production đang chạy vì cần đăng nhập tài khoản thật. Một câu về rò nước dưới bồn rửa trích quy trình "tắc thoát" thay vì "rò rỉ ống", cho thấy giới hạn của tìm theo từ.
- **Triển khai trên Vercel gói miễn phí:** không có máy quét virus (ClamAV chỉ có trong cấu hình Docker) nên bản Vercel **không nhận tệp đính kèm mới** (chọn từ chối thay vì nhận tệp chưa quét); muốn trình diễn tải tệp phải dùng bản Docker ở máy cá nhân. Không có tiến trình chạy nền thường trực cho kiểm tra SLA và hàng đợi email; các việc này chạy theo lượt truy cập nên không bảo đảm đúng lịch khi không có ai dùng hệ thống.
- **Phạm vi:** bảng trạng thái căn/buồng phòng, lịch bảo trì và lịch nghỉ của nhân sự chỉ phục vụ phân công và theo dõi sự cố, không phải chức năng chính của đề tài.
