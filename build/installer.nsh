!include "LogicLib.nsh"
!include "Sections.nsh"
!include "MUI2.nsh"

!define ADDOM_KEEP_LOCAL_DATA_SECTION_IDX 1

!macro DeleteVaultArtifacts profileRoot
  Delete "${profileRoot}\vault.json"
  Delete "${profileRoot}\vault.json.*.tmp"
!macroend

!macro RemoveProfileRoot profileRoot
  RMDir /r "${profileRoot}"
!macroend

!macro customInstall
  # Launch the installed executable directly. Shell shortcuts are still created,
  # but they are not a reliable process-handoff target during an in-place update.
  StrCpy $launchLink "$appExe"
!macroend

# Finish page without repeating the product name: the heading and the window title already name it.
# The body joins NSIS's own "completed successfully" and "click Finish" lines for each language;
# the check box opens the app as the default page does, with --updated after an in-place update.
!macro customFinishPage
  !ifndef HIDE_RUN_AFTER_FINISH
    Function StartApp
      ${if} ${isUpdated}
        StrCpy $1 "--updated"
      ${else}
        StrCpy $1 ""
      ${endif}
      ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
    FunctionEnd

    !define MUI_FINISHPAGE_RUN
    !define MUI_FINISHPAGE_RUN_FUNCTION "StartApp"
    !define MUI_FINISHPAGE_RUN_TEXT "$(addomFinishRun)"
  !endif
  !define MUI_FINISHPAGE_TEXT "$(addomFinishText)"
  !insertmacro MUI_PAGE_FINISH
!macroend

# The install-mode pages (who to install for, which copy to remove) take their text from electron-builder,
# which has none for these languages and falls back to English around translated buttons. These later
# definitions replace that fallback; NSIS keeps the last one and warns (6030), so the warning is off here.
!macro addomInstallModeStrings
  !pragma warning push
  !pragma warning disable 6030
  # Portuguese (Portugal)
  LangString chooseInstallationOptions 2070 "Escolha as opções de instalação"
  LangString chooseUninstallationOptions 2070 "Escolha as opções de desinstalação"
  LangString whichInstallationShouldBeRemoved 2070 "Que instalação deve ser removida?"
  LangString whoShouldThisApplicationBeInstalledFor 2070 "Para quem deve ser instalada esta aplicação?"
  LangString selectUserMode 2070 "Selecione se pretende disponibilizar este software para todos os utilizadores ou apenas para si"
  LangString whichInstallationRemove 2070 "Este software está instalado para o computador (todos os utilizadores) e para o utilizador.$\r$\nQue instalação pretende remover?"
  LangString freshInstallForAll 2070 "Instalação nova para todos os utilizadores. (pede credenciais de administrador)"
  LangString freshInstallForCurrent 2070 "Instalação nova apenas para o utilizador atual."
  LangString onlyForMe 2070 "Apenas para &mim"
  LangString forAll 2070 "Qualquer pessoa que use este computador (&todos os utilizadores)"
  LangString loginWithAdminAccount 2070 "Para continuar, tem de iniciar sessão com uma conta do grupo de administradores..."
  LangString perUserInstallExists 2070 "Já existe uma instalação para o utilizador."
  LangString perUserInstall 2070 "Existe uma instalação para o utilizador."
  LangString perMachineInstallExists 2070 "Já existe uma instalação para o computador."
  LangString perMachineInstall 2070 "Existe uma instalação para o computador."
  LangString reinstallUpgrade 2070 "Vai reinstalar/atualizar."
  LangString uninstall 2070 "Vai desinstalar."
  # Ukrainian
  LangString chooseInstallationOptions 1058 "Виберіть параметри встановлення"
  LangString chooseUninstallationOptions 1058 "Виберіть параметри видалення"
  LangString whichInstallationShouldBeRemoved 1058 "Яке встановлення слід видалити?"
  LangString whoShouldThisApplicationBeInstalledFor 1058 "Для кого встановити цю програму?"
  LangString selectUserMode 1058 "Виберіть, чи зробити цю програму доступною для всіх користувачів чи лише для вас"
  LangString whichInstallationRemove 1058 "Цю програму встановлено і для комп'ютера (усі користувачі), і для користувача.$\r$\nЯке встановлення ви хочете видалити?"
  LangString freshInstallForAll 1058 "Нове встановлення для всіх користувачів. (буде запит облікових даних адміністратора)"
  LangString freshInstallForCurrent 1058 "Нове встановлення лише для поточного користувача."
  LangString onlyForMe 1058 "Лише для &мене"
  LangString forAll 1058 "Для всіх, хто користується цим комп'ютером (&усі користувачі)"
  LangString loginWithAdminAccount 1058 "Щоб продовжити, увійдіть в обліковий запис із групи адміністраторів..."
  LangString perUserInstallExists 1058 "Встановлення для користувача вже існує."
  LangString perUserInstall 1058 "Є встановлення для користувача."
  LangString perMachineInstallExists 1058 "Встановлення для комп'ютера вже існує."
  LangString perMachineInstall 1058 "Є встановлення для комп'ютера."
  LangString reinstallUpgrade 1058 "Буде перевстановлено/оновлено."
  LangString uninstall 1058 "Буде видалено."
  # Vietnamese
  LangString chooseInstallationOptions 1066 "Chọn tùy chọn cài đặt"
  LangString chooseUninstallationOptions 1066 "Chọn tùy chọn gỡ cài đặt"
  LangString whichInstallationShouldBeRemoved 1066 "Nên gỡ bản cài đặt nào?"
  LangString whoShouldThisApplicationBeInstalledFor 1066 "Cài đặt ứng dụng này cho ai?"
  LangString selectUserMode 1066 "Chọn cung cấp phần mềm này cho mọi người dùng hay chỉ cho riêng bạn"
  LangString whichInstallationRemove 1066 "Phần mềm này được cài cho cả máy (mọi người dùng) và cho từng người dùng.$\r$\nBạn muốn gỡ bản cài đặt nào?"
  LangString freshInstallForAll 1066 "Cài mới cho mọi người dùng. (sẽ hỏi thông tin quản trị viên)"
  LangString freshInstallForCurrent 1066 "Cài mới chỉ cho người dùng hiện tại."
  LangString onlyForMe 1066 "Chỉ cho &tôi"
  LangString forAll 1066 "Bất kỳ ai dùng máy tính này (&mọi người dùng)"
  LangString loginWithAdminAccount 1066 "Bạn cần đăng nhập bằng tài khoản thuộc nhóm quản trị viên để tiếp tục..."
  LangString perUserInstallExists 1066 "Đã có bản cài đặt cho người dùng."
  LangString perUserInstall 1066 "Có bản cài đặt cho người dùng."
  LangString perMachineInstallExists 1066 "Đã có bản cài đặt cho máy."
  LangString perMachineInstall 1066 "Có bản cài đặt cho máy."
  LangString reinstallUpgrade 1066 "Sẽ cài lại/nâng cấp."
  LangString uninstall 1066 "Sẽ gỡ cài đặt."
  # Norwegian Bokmål
  LangString chooseInstallationOptions 1044 "Velg installasjonsalternativer"
  LangString chooseUninstallationOptions 1044 "Velg avinstallasjonsalternativer"
  LangString whichInstallationShouldBeRemoved 1044 "Hvilken installasjon skal fjernes?"
  LangString whoShouldThisApplicationBeInstalledFor 1044 "Hvem skal dette programmet installeres for?"
  LangString selectUserMode 1044 "Velg om programvaren skal være tilgjengelig for alle brukere eller bare for deg"
  LangString whichInstallationRemove 1044 "Denne programvaren er installert både for maskinen (alle brukere) og for brukeren.$\r$\nHvilken installasjon vil du fjerne?"
  LangString freshInstallForAll 1044 "Ny installasjon for alle brukere. (ber om administratorlegitimasjon)"
  LangString freshInstallForCurrent 1044 "Ny installasjon bare for gjeldende bruker."
  LangString onlyForMe 1044 "Bare for &meg"
  LangString forAll 1044 "Alle som bruker denne datamaskinen (&alle brukere)"
  LangString loginWithAdminAccount 1044 "Du må logge på med en konto i administratorgruppen for å fortsette..."
  LangString perUserInstallExists 1044 "Det finnes allerede en installasjon for brukeren."
  LangString perUserInstall 1044 "Det finnes en installasjon for brukeren."
  LangString perMachineInstallExists 1044 "Det finnes allerede en installasjon for maskinen."
  LangString perMachineInstall 1044 "Det finnes en installasjon for maskinen."
  LangString reinstallUpgrade 1044 "Vil installere på nytt/oppgradere."
  LangString uninstall 1044 "Vil avinstallere."
  # Arabic
  LangString chooseInstallationOptions 1025 "اختر خيارات التثبيت"
  LangString chooseUninstallationOptions 1025 "اختر خيارات إلغاء التثبيت"
  LangString whichInstallationShouldBeRemoved 1025 "أي تثبيت يجب إزالته؟"
  LangString whoShouldThisApplicationBeInstalledFor 1025 "لمن يجب تثبيت هذا التطبيق؟"
  LangString selectUserMode 1025 "اختر ما إذا كنت تريد إتاحة هذا البرنامج لجميع المستخدمين أو لك وحدك"
  LangString whichInstallationRemove 1025 "هذا البرنامج مثبت للجهاز (جميع المستخدمين) وللمستخدم معًا.$\r$\nأي تثبيت تريد إزالته؟"
  LangString freshInstallForAll 1025 "تثبيت جديد لجميع المستخدمين. (سيطلب بيانات اعتماد المسؤول)"
  LangString freshInstallForCurrent 1025 "تثبيت جديد للمستخدم الحالي فقط."
  LangString onlyForMe 1025 "لي &فقط"
  LangString forAll 1025 "أي شخص يستخدم هذا الكمبيوتر (&جميع المستخدمين)"
  LangString loginWithAdminAccount 1025 "يجب تسجيل الدخول بحساب عضو في مجموعة المسؤولين للمتابعة..."
  LangString perUserInstallExists 1025 "يوجد تثبيت للمستخدم بالفعل."
  LangString perUserInstall 1025 "يوجد تثبيت للمستخدم."
  LangString perMachineInstallExists 1025 "يوجد تثبيت للجهاز بالفعل."
  LangString perMachineInstall 1025 "يوجد تثبيت للجهاز."
  LangString reinstallUpgrade 1025 "ستتم إعادة التثبيت/الترقية."
  LangString uninstall 1025 "ستتم إزالة التثبيت."
  # Thai
  LangString chooseInstallationOptions 1054 "เลือกตัวเลือกการติดตั้ง"
  LangString chooseUninstallationOptions 1054 "เลือกตัวเลือกการถอนการติดตั้ง"
  LangString whichInstallationShouldBeRemoved 1054 "ควรเอาการติดตั้งใดออก?"
  LangString whoShouldThisApplicationBeInstalledFor 1054 "ควรติดตั้งแอปพลิเคชันนี้ให้ใคร?"
  LangString selectUserMode 1054 "เลือกว่าจะให้ผู้ใช้ทุกคนใช้ซอฟต์แวร์นี้ได้ หรือเฉพาะคุณเท่านั้น"
  LangString whichInstallationRemove 1054 "ซอฟต์แวร์นี้ติดตั้งไว้ทั้งสำหรับเครื่อง (ผู้ใช้ทุกคน) และสำหรับผู้ใช้$\r$\nคุณต้องการเอาการติดตั้งใดออก?"
  LangString freshInstallForAll 1054 "ติดตั้งใหม่สำหรับผู้ใช้ทุกคน (จะขอข้อมูลประจำตัวผู้ดูแลระบบ)"
  LangString freshInstallForCurrent 1054 "ติดตั้งใหม่เฉพาะผู้ใช้ปัจจุบัน"
  LangString onlyForMe 1054 "เฉพาะ&ฉัน"
  LangString forAll 1054 "ทุกคนที่ใช้คอมพิวเตอร์เครื่องนี้ (&ผู้ใช้ทุกคน)"
  LangString loginWithAdminAccount 1054 "คุณต้องเข้าสู่ระบบด้วยบัญชีที่อยู่ในกลุ่มผู้ดูแลระบบเพื่อดำเนินการต่อ..."
  LangString perUserInstallExists 1054 "มีการติดตั้งสำหรับผู้ใช้อยู่แล้ว"
  LangString perUserInstall 1054 "มีการติดตั้งสำหรับผู้ใช้"
  LangString perMachineInstallExists 1054 "มีการติดตั้งสำหรับเครื่องอยู่แล้ว"
  LangString perMachineInstall 1054 "มีการติดตั้งสำหรับเครื่อง"
  LangString reinstallUpgrade 1054 "จะติดตั้งใหม่/อัปเกรด"
  LangString uninstall 1054 "จะถอนการติดตั้ง"
  # Slovak
  LangString freshInstallForCurrent 1051 "Nová inštalácia iba pre aktuálneho používateľa."
  LangString perUserInstallExists 1051 "Inštalácia pre používateľa už existuje."
  LangString perUserInstall 1051 "Existuje inštalácia pre používateľa."
  LangString perMachineInstallExists 1051 "Inštalácia pre počítač už existuje."
  LangString perMachineInstall 1051 "Existuje inštalácia pre počítač."
  LangString reinstallUpgrade 1051 "Preinštaluje sa/aktualizuje."
  LangString uninstall 1051 "Odinštaluje sa."
  !pragma warning pop
!macroend

# One string per installer language (electron-builder's bundled list, by Windows language id).
# Defined after the languages are loaded; the uninstaller has no finish page text of ours.
!macro customHeader
  !insertmacro addomInstallModeStrings
  !ifndef BUILD_UNINSTALLER
    LangString addomFinishText 1033 "Setup was completed successfully.$\r$\n$\r$\nClick Finish to close Setup."
    LangString addomFinishText 1031 "Die Installation wurde erfolgreich abgeschlossen.$\r$\n$\r$\nKlicken Sie auf Fertigstellen, um den Installations-Assistenten zu schließen."
    LangString addomFinishText 1036 "L'installation s'est terminée avec succès.$\r$\n$\r$\nCliquez sur Fermer pour quitter le programme d'installation."
    LangString addomFinishText 3082 "La instalación se ha finalizado correctamente.$\r$\n$\r$\nPresione Terminar para cerrar este asistente."
    LangString addomFinishText 2052 "安装程序已成功地运行完成。$\r$\n$\r$\n单击 [完成(F)] 关闭此向导。"
    LangString addomFinishText 1028 "安裝已完成。$\r$\n$\r$\n按 [完成(F)] 關閉安裝程式。"
    LangString addomFinishText 1041 "インストールに成功しました。$\r$\n$\r$\nウィザードを閉じるには [完了] を押してください。"
    LangString addomFinishText 1042 "설치가 성공적으로 완료되었습니다.$\r$\n$\r$\n설치 프로그램을 마치려면 '마침' 버튼을 눌러 주세요."
    LangString addomFinishText 1040 "L'installazione è stata completata correttamente.$\r$\n$\r$\nScegli 'Chiudi' per chiudere il programma di installazione."
    LangString addomFinishText 1043 "De installatie is succesvol voltooid.$\r$\n$\r$\nKlik op Voltooien om deze wizard te sluiten."
    LangString addomFinishText 1030 "Installationsguiden blev gennemført.$\r$\n$\r$\nTryk på Afslut for at lukke installationsguiden."
    LangString addomFinishText 1053 "Guiden avslutades korrekt.$\r$\n$\r$\nKlicka på Slutför för att avsluta guiden."
    LangString addomFinishText 1044 "Installasjonen ble fullført uten feil.$\r$\n$\r$\nTrykk Ferdig for å avslutte installasjonsprogrammet."
    LangString addomFinishText 1035 "Asennus onnistui.$\r$\n$\r$\nValitse Valmis sulkeaksesi asennusohjelman."
    LangString addomFinishText 1049 "Установка успешно завершена.$\r$\n$\r$\nНажмите кнопку $\"Готово$\" для выхода из программы установки."
    LangString addomFinishText 2070 "A instalação foi concluída com sucesso.$\r$\n$\r$\nClique em Terminar para fechar este assistente."
    LangString addomFinishText 1046 "A instalação foi completada com sucesso.$\r$\n$\r$\nClique em Concluir para fechar o instalador."
    LangString addomFinishText 1045 "Instalacja zakończona pomyślnie.$\r$\n$\r$\nKliknij przycisk 'Zakończ', aby zakończyć działanie instalatora."
    LangString addomFinishText 1058 "Встановлення успішно завершено.$\r$\n$\r$\nНатисніть Кінець для виходу."
    LangString addomFinishText 1029 "Instalace byla úspěšně dokončena.$\r$\n$\r$\nKliknutím na tlačítko Dokončit ukončíte tohoto průvodce."
    LangString addomFinishText 1051 "Inštalácia bola dokončená úspešne.$\r$\n$\r$\nKliknite na tlačidlo Dokončiť a tento sprievodca sa ukončí."
    LangString addomFinishText 1038 "A telepítés sikeresen befejeződött.$\r$\n$\r$\nA Befejezés gomb megnyomásával zárja be a varázslót."
    LangString addomFinishText 1025 "إنتهت عملية التنصيب بنجاح.$\r$\n$\r$\nإضغط إنهاء لإغلاق مرشد الإعداد."
    LangString addomFinishText 1055 "Kurulum başarıyla tamamlandı.$\r$\n$\r$\nLütfen 'Bitir'e basarak kurulumu sonlandırın."
    LangString addomFinishText 1054 "การติดตั้งเสร็จสมบูรณ์$\r$\n$\r$\nกด เสร็จสิ้นเพื่อปิดตัวติดตั้งอัติโนมัติ"
    LangString addomFinishText 1066 "Việc cài đặt đã hoàn tất thành công.$\r$\n$\r$\nNhấn “Hoàn thành” để đóng Trình trợ lí."
    !ifndef HIDE_RUN_AFTER_FINISH
      LangString addomFinishRun 1033 "&Open now"
      LangString addomFinishRun 1031 "Jetzt &öffnen"
      LangString addomFinishRun 1036 "&Ouvrir maintenant"
      LangString addomFinishRun 3082 "&Abrir ahora"
      LangString addomFinishRun 2052 "立即打开(&O)"
      LangString addomFinishRun 1028 "立即開啟(&O)"
      LangString addomFinishRun 1041 "今すぐ開く(&O)"
      LangString addomFinishRun 1042 "지금 열기(&O)"
      LangString addomFinishRun 1040 "&Apri ora"
      LangString addomFinishRun 1043 "Nu &openen"
      LangString addomFinishRun 1030 "&Åbn nu"
      LangString addomFinishRun 1053 "&Öppna nu"
      LangString addomFinishRun 1044 "&Åpne nå"
      LangString addomFinishRun 1035 "&Avaa nyt"
      LangString addomFinishRun 1049 "&Открыть сейчас"
      LangString addomFinishRun 2070 "&Abrir agora"
      LangString addomFinishRun 1046 "&Abrir agora"
      LangString addomFinishRun 1045 "&Otwórz teraz"
      LangString addomFinishRun 1058 "&Відкрити зараз"
      LangString addomFinishRun 1029 "&Otevřít nyní"
      LangString addomFinishRun 1051 "&Otvoriť teraz"
      LangString addomFinishRun 1038 "&Megnyitás most"
      LangString addomFinishRun 1025 "فتح الآن"
      LangString addomFinishRun 1055 "Şimdi &aç"
      LangString addomFinishRun 1054 "เปิดตอนนี้"
      LangString addomFinishRun 1066 "&Mở ngay"
    !endif
  !endif
!macroend

!macro customUnWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "Your Local ADDOM Data"
  !define MUI_WELCOMEPAGE_TEXT "ADDOM stores local data on this Windows account.$\r$\n$\r$\nThat data can include encrypted API keys, conversation history, memory logs, artifacts, project sessions, settings, and cached attachment contents.$\r$\n$\r$\nUninstall keeps your local history and settings by default, so they are there if you install ADDOM again. API keys are always deleted.$\r$\n$\r$\nAnyone with access to this Windows account may be able to read the data that is kept. To delete everything, go back and clear the option to keep it."
  !insertmacro MUI_UNPAGE_WELCOME
!macroend

!macro customUnInstallSection
  Section "un.Keep local history and settings after uninstall" addomKeepLocalDataSection
  SectionEnd
!macroend

!macro customUnInstall
  Push $R0
  StrCpy $R0 "0"
  ${If} ${SectionIsSelected} ${ADDOM_KEEP_LOCAL_DATA_SECTION_IDX}
    StrCpy $R0 "1"
  ${EndIf}

  ${if} ${isUpdated}
    Goto addom_local_data_cleanup_done
  ${endif}

  RMDir /r "$TEMP\addom-attachments"

  ${if} $installMode == "all"
    SetShellVarContext current
  ${endif}

  ${if} $R0 == "1"
    !insertmacro DeleteVaultArtifacts "$APPDATA\${APP_FILENAME}"
    !ifdef APP_PRODUCT_FILENAME
      !insertmacro DeleteVaultArtifacts "$APPDATA\${APP_PRODUCT_FILENAME}"
    !endif
    !ifdef APP_PACKAGE_NAME
      !insertmacro DeleteVaultArtifacts "$APPDATA\${APP_PACKAGE_NAME}"
    !endif
  ${else}
    !insertmacro RemoveProfileRoot "$APPDATA\${APP_FILENAME}"
    !ifdef APP_PRODUCT_FILENAME
      !insertmacro RemoveProfileRoot "$APPDATA\${APP_PRODUCT_FILENAME}"
    !endif
    !ifdef APP_PACKAGE_NAME
      !insertmacro RemoveProfileRoot "$APPDATA\${APP_PACKAGE_NAME}"
    !endif
  ${endif}

  ${if} $installMode == "all"
    SetShellVarContext all
  ${endif}

  addom_local_data_cleanup_done:
  Pop $R0
!macroend
