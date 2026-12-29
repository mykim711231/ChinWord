# 예문 음성

HSK 주제 단어와 성어의 `example.zh`를 표준 중국어 합성 음성으로 변환한다.
파일은 `app/public/tts/<SHA-1 앞 12자리>.mp3`에 저장하고,
`app/src/data/zh-tts-manifest.json`에 원문과 파일 이름을 연결한다.
기존 단어 음성은 유지한다. 같은 문장은 파일 하나를 공유한다.

설정에서 재생 방식을 **녹음 음성**으로 선택하면 예문 버튼이 MP3를 재생한다.
기기 음성 모드에서는 기기의 중국어 TTS를 사용한다. MP3 재생 실패 시에도
기기 음성으로 대체한다.

## 재생성

Python 3.12 환경에서 `app` 디렉터리를 기준으로 실행한다.
먼저 `npm run build-content`로 주제 데이터를 생성한다.

```powershell
py -3.12 -m venv .venv-example-tts
.\.venv-example-tts\Scripts\python.exe -m pip install -r scripts/example-tts-requirements.txt
.\.venv-example-tts\Scripts\python.exe -X utf8 scripts/build-example-tts.py --model-dir "$env:TEMP/chinword-piper-model" --workers 6
```

최초 실행은 모델과 중국어 발음 자료를 내려받는다. 모델은 저장소 밖에 두며,
주 음성 모델과 발음 모델의 SHA-256을 확인한다. 기존 MP3는 건너뛰고
100개마다 매니페스트를 저장하므로 중단 후 재실행할 수 있다.
작업 수는 메모리와 CPU에 맞춰 조정한다. 기존 파일을 다시 합성하려면
해당 파일과 매니페스트 항목을 확인한 뒤 별도로 제거해야 한다.

`上了当`이 포함된 예문 한 건은 합성기의 읽기 오류를 보정하는 규칙을 사용한다.
보정 음성을 다시 만들려면 생성 명령에 `--refresh-overrides`를 추가한다.

## 모델과 출처

- Piper 1.9.3, 음성 모델 [cn_aishell3](https://huggingface.co/writeAPoemForYou/piper-voices-zh-AISHELL-3), 리비전 `be77d1b11c7bc242a6c897c513e1fd8f23aac0e3`. 모델 카드의 라이선스는 Apache 2.0이다.
- 음성 화자 ID 0, SSB0033. 22,050 Hz 모노, 64 kbps MP3로 변환했다.
- [AISHELL-3](https://openslr.org/93/)는 Beijing Shell Shell Technology Co., Ltd.의 중국어 음성 자료이며 Apache 2.0으로 제공된다. 모델 카드는 LibriTTS-R에서 초기화하고 AISHELL-3로 추가 학습했다고 명시한다.
- [LibriTTS-R](https://openslr.org/141/)은 Yuma Koizumi 외의 자료이며 CC BY 4.0으로 제공된다. 모델 사용 및 자료의 출처를 여기에 기록한다.
- 합성 음성은 원어민 강사의 직접 녹음이 아니다. 다독음과 성조의 정확성은 별도 청취 검토가 필요하다.
