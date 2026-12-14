# Quy trình thực nghiệm

Đề tài: *Hệ thống quản lý yêu cầu dịch vụ tích hợp AI hỗ trợ phân loại và truy xuất tri thức của đơn vị vận hành chuỗi căn hộ cho thuê.*

Tài liệu này định nghĩa cách đánh giá các thành phần AI và hiệu quả nghiệp vụ, kèm kết quả đã đo được. Mục 4.1 đến 4.4 dùng dữ liệu mô phỏng (đo đến ngày 2026-11-18), chỉ để kiểm tra pipeline và so sánh tương đối giữa các phương pháp. Mục 4.5 (cập nhật 2026-12-06) dùng 188 tin nhắn do 19 người viết theo thẻ tình huống, thu ngày 05/12/2026; đây là kết quả đưa vào báo cáo. Đợt thu 26–28/11/2026 (721 tin nhắn, 82 người viết) đã bị loại khỏi mọi kết quả vì không xác nhận được nguồn là người thật. Không diễn giải mục tiêu thành kết quả đã đạt.

## 1. Phạm vi "yêu cầu dịch vụ"

Yêu cầu dịch vụ gồm phản ánh của người thuê (gửi qua cổng, mã QR trong căn) và yêu cầu do nhân viên tiếp nhận hộ (điện thoại, email, quầy lễ tân). Tất cả đi vào một hàng đợi, ghi kênh tiếp nhận, và được bộ phận phụ trách xử lý nội bộ. Sáu nhóm dịch vụ và bộ phận phụ trách:

**Đối chiếu với tên đề tài.** Tên đề tài dùng cụm "yêu cầu hỗ trợ/dịch vụ của đơn vị". Trong đơn vị vận hành căn hộ, phần lớn yêu cầu đến từ người thuê và được các bộ phận nội bộ (kỹ thuật, an ninh, chăm sóc cư dân, buồng phòng) tiếp nhận, phân loại, giao việc và xử lý. Vì vậy "yêu cầu dịch vụ" ở đây là mọi yêu cầu đi vào hàng đợi của đơn vị, kể cả yêu cầu nhân viên tạo hộ hoặc tự tạo (ví dụ lễ tân ghi nhận sự cố khu chung, buồng phòng báo hỏng thiết bị khi dọn căn) với kênh `walk_in`/`phone`/`email`. Luồng xử lý, phân quyền, SLA và AI giống nhau cho mọi nguồn; không có luồng riêng cho yêu cầu giữa hai bộ phận nội bộ không liên quan đến căn hộ (ví dụ mua sắm, nhân sự). Định nghĩa này cần đưa vào chương 1 của báo cáo.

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
| `docs/study/private/` (không đưa lên Git) | 188 tin nhắn của 19 người viết | Người viết qua 4 phiên bản form (A–D), thu ngày 05/12/2026; nhóm xác nhận mỗi mã là một người, chưa kiểm chứng độc lập | Chia theo người viết (seed 20261205): 12 người cho tập kiểm tra, 7 người cho tập dev |
| ↳ tập kiểm tra | 120 câu | Hai người gán nhãn độc lập; 48 câu lệch được chốt theo hướng dẫn gán nhãn (nhóm đề xuất, được nhóm duyệt) | Kiểm tra cuối, chỉ chạy một lần |
| ↳ tập dev | 68 câu | Hai người gán nhãn độc lập (kappa nhóm 0,89, ưu tiên 0,64); 20 câu lệch được nhóm chốt theo hướng dẫn | Dùng huấn luyện bổ sung (`--extra-train`) và kiểm tra luật ưu tiên; xem mục 4.5 và 7 |
| `apps/ai/data/rental_knowledge.json` | 28 quy trình | Quy trình mô phỏng do nhóm soạn | Kho tri thức |
| `apps/ai/data/rental_retrieval_dev.csv` | 28 có đáp án + 8 ngoài phạm vi | Viết riêng | Chỉ dùng để hiệu chỉnh ngưỡng |
| `apps/ai/data/rental_retrieval_questions.csv` | 52 có đáp án + 12 ngoài phạm vi | Viết riêng, khóa trước khi hiệu chỉnh | Kiểm tra truy xuất |
| `apps/api/src/evaluation/priority_scenarios.json` | 60 tình huống | Trợ lý AI soạn theo định nghĩa ưu tiên | Kiểm tra gợi ý ưu tiên |
| `apps/ai/tests/fixtures/rental_related_scenarios.json` | 7 kịch bản | Nhóm tự viết | Kiểm tra gợi ý liên quan |

Rủi ro chính: tập huấn luyện và tập kiểm tra mô phỏng do cùng nhóm/công cụ viết nên có "giọng văn" giống nhau, làm điểm cao hơn thực tế. Vì vậy kết quả cuối phải lấy trên tập do người thật viết (mục 6). Dữ liệu thật của người thuê, nếu có, phải được ẩn danh bằng `python -m apps.ai.training.prepare_caseflow_dataset` và chia theo thời gian hoặc theo người gửi, không chia ngẫu nhiên các câu của cùng một hồ sơ.

## 4. Thí nghiệm và kết quả hiện có

Tái lập: `npm run evaluate:ai`, `npm run evaluate:retrieval`, `npm run evaluate:priority`, `python -m apps.ai.evaluation.evaluate_related`. Báo cáo ghi tại `artifacts/ai-evaluation/`.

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

### 4.5 Kết quả trên tin nhắn do người thật viết (cập nhật 2026-12-07)

**Thu thập.** 19 trong 20 mã người viết đã trả lời (thiếu một mã), 188 tin nhắn, theo thẻ tình huống, chia 4 phiên bản form. Tập kiểm tra (12 người, 120 câu) và tập dev (7 người, 68 câu) tách theo người viết, hạt giống 20261205. Nhóm xác nhận mỗi mã là một người nhưng không có bằng chứng độc lập; một số dấu hiệu (giọng văn theo thứ tự mã, câu gần giống nhau giữa các mã) chưa được loại trừ. Tập dev đã được hai người gán nhãn và dùng cho thí nghiệm huấn luyện bổ sung; kết quả sau khi thêm dev được trình bày riêng ở mục 7. Các kết quả chính dưới đây dùng mô hình chỉ học 300 câu soạn sẵn. Dữ liệu và kết quả chi tiết nằm ở `docs/study/private/` (không đưa lên Git).

**Đồng thuận nhãn tập dev (68 câu, trước khi chốt bất đồng).**

| Nhãn | Tỷ lệ trùng | Cohen's kappa |
|---|---|---|
| Nhóm dịch vụ | 91,18% (62/68) | 0,8925 |
| Mức ưu tiên | 75,00% (51/68) | 0,6403 (kappa có trọng số bậc hai: 0,8581) |

Có 20 câu bất đồng ở ít nhất một nhãn: 6 câu lệch nhóm dịch vụ và 17 câu lệch ưu tiên, trong đó 3 câu lệch cả hai. Ngày 07/12/2026, chủ dự án xác nhận giữ toàn bộ nhãn đang chốt theo bản đề xuất, gồm mức Cao cho d010, d051 và d056. Đây là quyết định chốt nhãn của chủ dự án, không phải xác nhận chuyên gia hay một vòng gán nhãn độc lập mới. Hai bản A/B được giữ nguyên; Kappa được tính từ nhãn ban đầu. Bản xuất cuối gồm đủ 68 câu; biên bản duyệt và dấu kiểm tra nguồn lưu tại `docs/study/private/split_2026-12-05/dev_adjudication_approval.json`.

**Đồng thuận nhãn (120 câu, hai người độc lập).**

| Nhãn | Tỷ lệ trùng | Cohen's kappa |
|---|---|---|
| Nhóm dịch vụ | 85,0% (102/120) | 0,82 |
| Mức ưu tiên | 72,5% (87/120) | 0,62 (kappa có trọng số bậc hai: 0,82) |

48 câu lệch. Về nhóm (18 câu), chủ yếu quanh "Hỗ trợ chung": 9 câu một người chọn "Ra vào và an ninh" (thẻ từ, thủ tục tạm trú), 6 câu chọn "Cấp thoát nước" (thấm dột). Về mức ưu tiên (33 câu), chủ yếu giữa "cao" và "bình thường" (13 câu), "thấp" và "bình thường" (9 câu); 8 câu một người xếp khẩn cấp còn người kia thì không. Nhãn cuối của 48 câu này do nhóm đề xuất theo hướng dẫn gán nhãn và thống nhất với các câu tương tự đã đồng ý, rồi được nhóm duyệt; người gán nhãn không họp bàn lại. Vì vậy các câu lệch nghiêng theo quy tắc của hướng dẫn, và độ đồng thuận về ưu tiên chỉ ở mức khá.

**Phân loại nhóm dịch vụ (120 câu, mô hình học 300 câu soạn sẵn).**

| Phương án | Accuracy | Macro-F1 | Recall thấp nhất | Thời gian/câu |
|---|---|---|---|---|
| Đoán nhãn phổ biến nhất | 0,19 | 0,05 | 0,00 | <0,01 ms |
| Luật từ khóa | 0,60 | 0,60 | 0,22 (cấp thoát nước) | 0,02 ms |
| **TF-IDF lai + LR (mô hình cục bộ đang dùng)** | **0,81** | **0,82** | 0,64 (hỗ trợ chung) | 0,24 ms |
| TF-IDF từ + SVM | 0,83 | 0,84 | 0,61 (hỗ trợ chung) | 0,11 ms |
| Chỉ mô hình ngôn ngữ (`gpt-4.1-mini`) | 0,96 | 0,97 | chưa tính | khoảng 1,8 giây |
| Kết hợp (mô hình cục bộ, luật và mô hình ngôn ngữ) | 0,81* | 0,88* | chưa tính | khoảng 1,8 giây |

\*Nhánh kết hợp để 15% câu lại cho người chọn; các câu này tính là chưa đúng. Chưa tính độ chính xác riêng trên 85% câu được tự quyết.

**Đánh giá lại phiên bản `v4` trên tập đã xem (14/12/2026).** Bản `v4` (commit b55c46b) thêm xử lý tiếng Việt không dấu cho mô hình lai. Ngày 14/12/2026, nhóm chạy lại `python -m apps.ai.evaluation.evaluate` trên cùng 120 câu kiểm tra. Đây là **lần xem thứ ba** của tập này, nên các số dưới đây không phải đánh giá mù và không thay cho số báo cáo chính 0,82 ở bảng trên.

| Mô hình lai `v4`, dữ liệu học | Accuracy | Macro-F1 | Recall thấp nhất | Thời gian/câu |
|---|---|---|---|---|
| 300 câu soạn sẵn (cùng cấu hình bảng trên) | 0,82 | 0,83 | 0,64 (hỗ trợ chung) | 0,44 ms |
| 300 câu soạn sẵn + 68 câu dev (368 câu, cấu hình bản demo) | 0,90 | 0,90 | 0,87 (cấp thoát nước) | 0,39 ms |

So với bản trước, Macro-F1 tăng từ 0,82 lên 0,83 khi học 300 câu và từ 0,88 lên 0,90 khi thêm dev; mức chênh nhỏ so với cỡ mẫu 120 câu. Cả 120 câu kiểm tra đều có dấu, nên phần xử lý không dấu gần như không được tập này kiểm tra. Thời gian/câu đo trên máy cá nhân, chỉ dùng để so sánh tương đối. Kết quả lưu tại `docs/study/private/eval_2026-12-14/` (không đưa lên Git).

Với nhóm dịch vụ, mô hình ngôn ngữ đứng một mình chính xác nhất, nhưng chậm hơn trên 80 lần, tốn phí và phải gửi nội dung phản ánh cho nhà cung cấp bên ngoài. Mô hình cục bộ đạt 0,81 và là phương án dự phòng khi không gọi được dịch vụ ngoài.

**Mức ưu tiên (120 câu, 21 câu khẩn cấp).**

| Phương án | Accuracy | Recall khẩn cấp | Xếp thấp hơn thực tế |
|---|---|---|---|
| Bộ luật giải thích được (kèm nhóm do mô hình cục bộ dự đoán) | 0,75 | 0,86 (18/21) | 11,7% |
| Chỉ mô hình ngôn ngữ | 0,65 | 0,86 (18/21) | 11,7% |
| **Kết hợp (đang dùng)** | 0,68 | **1,00 (21/21)** | **4,2%** |

Kết hợp đánh đổi một phần độ chính xác tổng để không bỏ sót ca khẩn cấp: lỗi bỏ sót nguy hiểm hơn lỗi xếp dư. Luật ưu tiên đã được chỉnh nhiều lần trước ngày 05/12 dựa trên bộ 60 tình huống và đợt thu thập tháng 11 (đã loại khỏi báo cáo); tập kiểm tra 120 câu này chưa được dùng để chỉnh luật hay mô hình. Tuy nhiên hướng dẫn gán nhãn có các quy tắc rút ra từ đợt thu trước, nên nhãn và luật có thể khớp nhau hơn một tập hoàn toàn độc lập. Mẫu 21 ca khẩn cấp nhỏ: 21/21 chưa loại trừ được tỷ lệ bỏ sót vài phần trăm.

**Dữ liệu đã đi qua nhà cung cấp bên ngoài.** Hai nhánh dùng mô hình ngôn ngữ gửi từng câu trong 120 câu tới OpenAI. Câu đồng ý của biểu mẫu ghi dữ liệu chỉ dùng cho đồ án và không chia sẻ cho bên khác; nhóm quyết định vẫn chạy và phải nêu việc này trong báo cáo.

**Trạng thái xử lý ngày 08/12/2026:** chủ dự án cho biết có thể liên hệ lại người tham gia; chưa có bằng chứng họ đã xác nhận tiếp tục sử dụng. Nội dung thông báo và cách ghi nhận nằm ở `docs/study/participant_followup.md`. Không coi việc có thể liên hệ là đã được đồng ý; các kết quả LLM của bộ này chưa dùng làm bằng chứng chính không kèm hạn chế. Giữ nguyên biểu mẫu đồng ý gốc và lịch sử; nếu có yêu cầu rút thì tạo phiên bản dữ liệu/kết quả mới cho các lần sử dụng tiếp theo.


### 4.4 Gợi ý phản ánh liên quan (7 kịch bản)

| Phương pháp | Precision | Recall | F1 |
|---|---|---|---|
| Chỉ lọc cùng cơ sở + 48 giờ | 0,43 | 1,00 | 0,60 |
| `hashing-char-context-v1` (văn bản + cùng thiết bị/căn) | 0,67 | 0,67 | 0,67 |

Bộ quá nhỏ để kết luận; ngưỡng 0,5 chưa hiệu chỉnh. Cần mở rộng lên ít nhất 30 kịch bản, chia theo kịch bản gốc, chọn ngưỡng trên tập validation riêng.

## 5. Tiêu chí nghiệm thu đề xuất

| Thành phần | Tiêu chí | Hiện trạng |
|---|---|---|
| Phân loại | Macro-F1 trên tập người thật viết cao hơn luật từ khóa; không nhãn nào có recall dưới 0,70 | Tập thật: 0,82 so với 0,60, **đạt** phần so sánh; recall thấp nhất 0,64 (hỗ trợ chung), **chưa đạt** ngưỡng 0,70 với mô hình chỉ học dữ liệu soạn sẵn |
| Truy xuất | Hit@3 ≥ 0,80 và từ chối đúng ≥ 0,70 trên bộ câu hỏi khóa | 0,85 và 0,75 (bộ mô phỏng, trước khi thêm chủ đề ngoài phạm vi) |
| Ưu tiên | Recall khẩn cấp ≥ 0,95 | Tập thật (21 ca khẩn cấp): luật 0,86, **chưa đạt**; kết hợp với mô hình ngôn ngữ 1,00, **đạt** nhưng mẫu nhỏ; xem mục 4.5 |
| Liên quan | F1 ≥ 0,80 trên ≥ 30 kịch bản | Chưa đủ kịch bản |
| Đồng thuận nhãn | Cohen's kappa ≥ 0,61 | Nhóm 0,82, **đạt**; ưu tiên 0,62, **đạt sát ngưỡng** |
| Nghiệp vụ | Thời gian trung vị giảm khi có gợi ý AI mà độ đúng không giảm (Wilcoxon cặp) | Chưa đo |
| Khả dụng | SUS ≥ 68, không có lỗi chặn tác vụ chính | Chưa đo |

## 6. Phần cần người thật thực hiện

Bộ công cụ và mẫu biểu ở `docs/study/` (`README.md` hướng dẫn chi tiết):

1. **Gán nhãn độc lập** tập kiểm tra bởi hai người → `python -m apps.ai.evaluation.analyze_study agreement …` (kappa, danh sách bất đồng). Đã làm với 120 câu, xem mục 4.5.
2. **Tập kiểm tra do người thật viết** → `python apps/ai/evaluation/evaluate.py --dataset … --output …`, thêm `--extra-train <csv>` để huấn luyện bổ sung bằng tập dev. Đã làm với 12 người viết, xem mục 4.5.
3. **Thử nghiệm có/không gợi ý AI** với 5–8 người đóng vai điều phối, đối trọng thứ tự → `python -m apps.ai.evaluation.analyze_study timing …` (trung vị, IQR, Wilcoxon cặp).
4. **Bảng hỏi SUS** sau buổi thử → `python -m apps.ai.evaluation.analyze_study sus …`.

Mọi báo cáo ghi phiên bản dữ liệu, mã nguồn (commit), ngày chạy và nêu rõ dữ liệu nào là mô phỏng. Không điền số giả cho các mục chưa đo.

## 7. Hạn chế đã biết (đưa vào báo cáo)

- **Dữ liệu huấn luyện:** 240/300 câu huấn luyện do trợ lý AI soạn. Trên tập mô phỏng mô hình đạt 0,95, trên tin nhắn người thật viết còn 0,81; chênh lệch này cho thấy tập mô phỏng có giọng văn gần tập huấn luyện.
- **Nguồn dữ liệu thật:** 19 người viết, 188 tin nhắn, theo thẻ tình huống, không phải yêu cầu phát sinh tự nhiên trong vận hành. Mỗi mã là một người theo xác nhận của nhóm, chưa kiểm chứng độc lập. Tập kiểm tra chỉ có 12 người viết (mỗi người nhiều câu), nên các câu không độc lập hoàn toàn. Đợt thu 26–28/11 đã bị loại hoàn toàn.
- **Nhãn:** hai người gán độc lập, kappa 0,82 (nhóm) và 0,62 (ưu tiên). 48/120 câu lệch được chốt theo đề xuất của nhóm rồi duyệt, không qua họp bàn của hai người gán nhãn, nên nhãn cuối nghiêng theo hướng dẫn gán nhãn.
- **Dùng tập dev sau khi đã xem tập kiểm tra:** sau khi gán nhãn tập dev (68 câu, kappa nhóm 0,89, ưu tiên 0,64, 20 câu lệch được nhóm chốt), nhóm huấn luyện thêm bằng tập này và đánh giá lại trên tập kiểm tra 120 câu: Macro-F1 của mô hình lai tăng từ 0,82 lên 0,88, recall "hỗ trợ chung" từ 0,64 lên 0,86. Đây là lần xem thứ hai trên cùng tập kiểm tra nên số 0,88 chỉ ghi là "sau khi thêm dev", không thay cho 0,82 (số báo cáo chính). Ngày 08/12/2026, theo yêu cầu chủ dự án, bản demo đã dùng 368 câu với phiên bản `hybrid-logreg-v2-90db349201d9`; không diễn giải việc triển khai này thành một lượt đánh giá mù mới. Ngày 14/12/2026, bản `v4` được đánh giá lại trên cùng tập (lần xem thứ ba): 0,83 khi học 300 câu, 0,90 khi thêm dev; xem mục 4.
- **Luật ưu tiên trên tập dev, trước sửa ngày 07/12:** 68 câu, độ chính xác 0,75, macro-F1 0,72, recall khẩn cấp 0,85 (11/13); luật xếp thiếu mức ở 20,6% số câu (14/68). Hai ca khẩn cấp bị bỏ sót là bình nóng lạnh rỉ nước gây tê tay và công tắc nhà tắm nổ lép bép; cửa thoát hiểm bị xích và bồn cầu tràn cũng nằm trong các lỗi xếp thiếu mức. Sau khi xem dev, đã bổ sung nhận diện “tê tê…tay” gắn với thiết bị điện và tiếng nổ lép bép/lép bén/lách tách tại công tắc, ổ điện. Kiểm tra hồi quy trên cùng 68 câu đạt accuracy 0,7794, macro-F1 0,7485, recall khẩn cấp 13/13, xếp thiếu mức 12/68. Đây là kết quả sau sửa trên tập đã xem, không phải đánh giá độc lập; cần bộ kiểm tra mới. Kết quả cũ được giữ nguyên, kết quả sau sửa lưu riêng tại `eval_2026-12-07/priority_dev_after_safety_fix` trong thư mục private.
- **Dữ liệu ra bên ngoài:** nhánh mô hình ngôn ngữ gửi 120 câu của người tham gia tới OpenAI, trái với câu đồng ý "không chia sẻ cho bên khác"; phải nêu trong báo cáo.
- **Gợi ý mức ưu tiên** là bộ luật giải thích được, không phải mô hình học máy. Luật đã được chỉnh trên bộ 60 tình huống và đợt thu tháng 11 đã bị loại; tập 120 câu mới chưa dùng để chỉnh. Hướng dẫn gán nhãn có quy tắc rút từ đợt thu trước nên có thể khớp với luật. Cần một bộ tin nhắn mới, có loại sự cố ngoài các thẻ, để đánh giá mù lại.
- **Mẫu nhỏ:** 21 ca khẩn cấp; con số 21/21 và 18/21 có khoảng tin cậy rộng.
- **Dự báo nguy cơ trễ SLA** (`apps/ai/models/sla_predictor.py`) học trên nhãn tổng hợp, chỉ là thử nghiệm: giao diện ghi "rủi ro (ước tính)", không đưa vào kết quả. Hạn xử lý thực tế do SLA theo giờ làm việc quyết định.
- **Gợi ý phản ánh liên quan** mới có 7 kịch bản; F1 0,67 chưa đủ để kết luận.
- **Truy xuất tri thức:** ngày 20/11/2026 kiểm tra lại trên dữ liệu Atlas (28 quy trình đã công bố, chỉ đọc), cả đường dịch vụ AI và đường dự phòng đều trả trích dẫn đúng chủ đề cho các câu thử; hiện tượng "0 trích dẫn" ghi ngày 18/11 không còn tái hiện. Chưa kiểm tra lại trên bản production đang chạy vì cần đăng nhập tài khoản thật. Một câu về rò nước dưới bồn rửa trích quy trình "tắc thoát" thay vì "rò rỉ ống", cho thấy giới hạn của tìm theo từ.
- **Triển khai trên Vercel gói miễn phí:** không có máy quét virus (ClamAV chỉ có trong cấu hình Docker) nên bản Vercel **không nhận tệp đính kèm mới** (chọn từ chối thay vì nhận tệp chưa quét); muốn trình diễn tải tệp phải dùng bản Docker ở máy cá nhân. Không có tiến trình chạy nền thường trực cho kiểm tra SLA và hàng đợi email; các việc này chạy theo lượt truy cập nên không bảo đảm đúng lịch khi không có ai dùng hệ thống.
- **Phạm vi:** bảng trạng thái căn/buồng phòng, lịch bảo trì và lịch nghỉ của nhân sự chỉ phục vụ phân công và theo dõi sự cố, không phải chức năng chính của đề tài.
