PERMISSIONS: dict[str, str] = {
    "users.manage": "Kullanıcı ve rol yönetimi",
    "settings.manage": "Sistem ayarları ve uyarı eşikleri",
    "org.manage": "Merkez, eğitim yılı, grup ve sınıf yönetimi",
    "imports.manage": "Sınav PDF aktarımı ve geri alma",
    "exams.manage": "Sınav düzenleme ve silme",
    "students.view": "Öğrenci görüntüleme",
    "students.edit": "Öğrenci düzenleme ve toplu yükleme",
    "students.delete": "Öğrenci silme ve geri alma",
    "students.purge": "Öğrenciyi kalıcı silme",
    "students.merge": "Öğrenci birleştirme / ayırma",
    "guidance.edit": "Rehberlik notu ve görüşme kaydı",
    "meetings.manage": "Görüşme dönemleri yönetimi",
    "alerts.manage": "Uyarıları inceleme",
    "ai.use": "Yapay zekâ analizi oluşturma",
    "ai.approve": "Analizleri düzenleme ve onaylama",
    "reports.create": "Rapor ve Excel çıktısı",
    "branch.view": "Branş analizi",
    "audit.view": "İşlem geçmişini görüntüleme",
    "backup.manage": "Yedekleme ve geri yükleme",
}

ALL = set(PERMISSIONS)

ROLES: dict[str, dict] = {
    "admin": {"name": "Sistem yöneticisi", "scope": "all", "perms": ALL},
    "coordinator": {"name": "Eğitim koordinatörü", "scope": "all",
                    "perms": ALL - {"users.manage", "backup.manage", "students.purge", "settings.manage"}},
    "center_manager": {"name": "Merkez sorumlusu", "scope": "center",
                       "perms": {"imports.manage", "exams.manage", "students.view", "students.edit", "students.delete", "students.merge",
                                 "guidance.edit", "meetings.manage", "alerts.manage", "ai.use", "ai.approve", "reports.create", "branch.view", "audit.view"}},
    "guidance": {"name": "Rehber öğretmen", "scope": "center",
                 "perms": {"students.view", "students.edit", "guidance.edit", "meetings.manage", "alerts.manage", "ai.use", "ai.approve",
                           "reports.create", "branch.view"}},
    "advisor": {"name": "Danışman öğretmen", "scope": "advisor",
                "perms": {"students.view", "guidance.edit", "alerts.manage", "ai.use", "reports.create"}},
    "branch": {"name": "Branş öğretmeni", "scope": "class", "perms": {"students.view", "branch.view", "reports.create"}},
}
