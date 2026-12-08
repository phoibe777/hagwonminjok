# 학원의민족

학원의민족은 학생과 학부모가 주변 학원을 한눈에 살펴보고 상담이나 수강 등록을 신청할 수 있는 서비스입니다. 소규모 학원 운영자에게는 학원과 수업을 지역의 학생과 학부모에게 알릴 공간을 제공합니다.

[배포 사이트 열기](https://hagwon-minjok.netlify.app/)

## 1. GitHub 소스 실행

GitHub에서 **Code → Download ZIP**으로 소스를 내려받고 압축을 풉니다. `index.html`이 있는 폴더를 기준으로 아래 방법 중 하나를 사용합니다. 실행하려면 인터넷 연결이 필요합니다.

### VS Code와 Live Server

1. VS Code에서 **파일 → 폴더 열기**를 선택해 `index.html`이 있는 폴더를 엽니다.
2. [공개 Supabase 설정 파일](https://hagwon-minjok.netlify.app/js/supabase-config.js)을 내려받아 프로젝트의 `js/supabase-config.js`로 저장합니다. 같은 `js` 폴더의 `config.example.js`를 복사하고 복사본 이름을 `config.js`로 바꿉니다.
3. VS Code에 [Live Server 확장](https://marketplace.visualstudio.com/items?itemName=ritwickdey.LiveServer)을 설치합니다. VS Code 탐색기에서 `index.html`을 우클릭한 뒤 **Open with Live Server**를 선택합니다.
4. 브라우저에서 [로컬 메인 화면](http://127.0.0.1:5500/)을 엽니다. 회원가입 확인 링크가 같은 로컬 사이트로 돌아오도록 주소에 `127.0.0.1:5500`을 사용합니다.

### 터미널 대체 방법

Python 3이 설치된 환경에서는 `index.html`이 있는 폴더에서 아래 명령을 실행할 수 있습니다.

#### Windows PowerShell

```powershell
Invoke-WebRequest -Uri "https://hagwon-minjok.netlify.app/js/supabase-config.js" -OutFile "js/supabase-config.js"
Copy-Item "js/config.example.js" "js/config.js"
python -m http.server 5500 --bind 127.0.0.1
```

#### macOS 또는 Linux

```sh
curl -fsSL https://hagwon-minjok.netlify.app/js/supabase-config.js -o js/supabase-config.js
cp js/config.example.js js/config.js
python3 -m http.server 5500 --bind 127.0.0.1
```

브라우저에서 [로컬 메인 화면](http://127.0.0.1:5500/)을 엽니다. 터미널에서 실행한 서버를 종료하려면 `Ctrl+C`를 누릅니다. 두 실행 방법 모두 배포 사이트와 같은 Supabase에 연결되며, 방문 기록과 설문 저장을 끈 예제 설정을 사용합니다.

## 2. 주요 기능 확인

**배포 사이트에서 바로 기능을 확인할 수 있습니다.** GitHub 소스를 직접 실행할 경우에는 로컬 주소를 사용합니다. 아래 절차는 두 환경에서 동일합니다.

| 화면 | 배포 주소 (Netlify) | 로컬 주소 | 확인할 동작 |
| --- | --- | --- | --- |
| 학원 검색 | [배포 메인](https://hagwon-minjok.netlify.app/) | [로컬 메인](http://127.0.0.1:5500/) | 지역·과목·학년·요일 검색, 수강료·수업 시간·별점 정렬, 학원 상세 |
| 학원 운영자 | [배포 운영자 화면](https://hagwon-minjok.netlify.app/operator.html) | [로컬 운영자 화면](http://127.0.0.1:5500/operator.html) | 회원가입, 학원·수업 등록 및 수정, 사진 등록, 상담 답장 |
| 학생·학부모 | [배포 마이페이지](https://hagwon-minjok.netlify.app/member.html) | [로컬 마이페이지](http://127.0.0.1:5500/member.html) | 회원가입, 찜 목록, 상담 내역과 새 답장 확인 |
| 사이트 관리자 | [배포 관리자 화면](https://hagwon-minjok.netlify.app/admin.html) | [로컬 관리자 화면](http://127.0.0.1:5500/admin.html) | 승인 대기 학원 검토, 승인·반려, 공개 상태 관리 |

### 학원 등록부터 검색까지

1. 위 표에서 **운영자 화면**에 접속하거나, 메인 화면의 상단 메뉴에서 **학원 운영자**를 누릅니다. 모바일이나 좁은 화면에서는 페이지 하단의 **학원 운영자** 링크를 이용할 수 있습니다. **이메일 회원가입**을 선택하고 확인 메일의 링크를 연 뒤 로그인합니다.
2. **새 학원 등록**에서 학원명, 지역, 주소, 소개와 수업을 입력합니다. 시연 시 **테스트 목적으로 인증 서류 제출을 생략합니다**를 선택할 수 있습니다. 저장하고 새로고침해 **내 학원**에 승인 대기 상태로 남아 있는지 확인합니다.
3. 별도 탭에서 같은 환경의 **관리자 화면**을 열고 **별도 이메일로 전달한 평가용 관리자 계정**으로 로그인합니다. **승인 대기** 탭에서 방금 등록한 학원을 열고 **승인 및 공개**를 누릅니다.
4. **메인 화면**에서 등록한 학원의 지역·과목·학년을 검색합니다. 결과의 **자세히 보기**에서 사진, 수강료와 수업 시간을 확인합니다.

### 상담 신청과 답장

1. 별도 브라우저 탭에서 같은 환경의 **메인 화면**을 열고 오른쪽 상단의 **로그인**을 누릅니다. 학생·학부모 화면의 **이메일 회원가입**에서 운영자 계정과 다른 이메일로 가입하고 확인 메일의 링크를 연 뒤 로그인합니다.
2. 메인 화면에서 승인된 학원을 검색해 상세에 들어가고 **상담 신청하기**를 눌러 제출합니다. 운영자 화면의 **상담·등록 요청** 탭에서 해당 요청을 찾아 답장을 작성하고 **수락 및 답장 보내기**를 누릅니다.
3. 학생·학부모 **마이페이지 → 내 상담·등록 요청**에서 수락 상태와 답장을 확인합니다. 학원 상세에서는 찜과 리뷰를 확인할 수 있습니다.
