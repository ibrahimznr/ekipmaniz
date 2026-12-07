#!/usr/bin/env python3
"""
Backend Test Suite for EKOS G-Draft Module
Tests all G-Draft endpoints with authentication
"""
import os
import requests
import json
import sys
from datetime import datetime

# Backend URL from environment
BACKEND_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://localhost:8001") + "/api"

# Test credentials
TEST_EMAIL = os.environ["TEST_ADMIN_EMAIL"]
TEST_PASSWORD = os.environ["TEST_ADMIN_PASSWORD"]

# Color codes for output
GREEN = '\033[92m'
RED = '\033[91m'
YELLOW = '\033[93m'
BLUE = '\033[94m'
RESET = '\033[0m'

class TestResults:
    def __init__(self):
        self.passed = []
        self.failed = []
        self.warnings = []
    
    def add_pass(self, test_name, details=""):
        self.passed.append((test_name, details))
        print(f"{GREEN}✓ PASS{RESET}: {test_name}")
        if details:
            print(f"  {details}")
    
    def add_fail(self, test_name, error):
        self.failed.append((test_name, error))
        print(f"{RED}✗ FAIL{RESET}: {test_name}")
        print(f"  {RED}Error: {error}{RESET}")
    
    def add_warning(self, test_name, warning):
        self.warnings.append((test_name, warning))
        print(f"{YELLOW}⚠ WARNING{RESET}: {test_name}")
        print(f"  {warning}")
    
    def print_summary(self):
        print("\n" + "="*80)
        print(f"{BLUE}TEST SUMMARY{RESET}")
        print("="*80)
        print(f"{GREEN}Passed: {len(self.passed)}{RESET}")
        print(f"{RED}Failed: {len(self.failed)}{RESET}")
        print(f"{YELLOW}Warnings: {len(self.warnings)}{RESET}")
        
        if self.failed:
            print(f"\n{RED}FAILED TESTS:{RESET}")
            for test_name, error in self.failed:
                print(f"  - {test_name}: {error}")
        
        if self.warnings:
            print(f"\n{YELLOW}WARNINGS:{RESET}")
            for test_name, warning in self.warnings:
                print(f"  - {test_name}: {warning}")
        
        print("="*80)
        return len(self.failed) == 0


def test_authentication(results):
    """Test 0: Authenticate and get JWT token"""
    print(f"\n{BLUE}[TEST 0] Authentication{RESET}")
    try:
        response = requests.post(
            f"{BACKEND_URL}/auth/login",
            json={"email": TEST_EMAIL, "password": TEST_PASSWORD},
            timeout=10
        )
        
        if response.status_code == 200:
            data = response.json()
            if "access_token" in data:
                token = data["access_token"]
                results.add_pass("Authentication", f"Token obtained successfully")
                return token
            else:
                results.add_fail("Authentication", "No access_token in response")
                return None
        else:
            results.add_fail("Authentication", f"Status {response.status_code}: {response.text}")
            return None
    except Exception as e:
        results.add_fail("Authentication", str(e))
        return None


def test_create_gdraft(results, token):
    """Test 1: Create a new G-Draft"""
    print(f"\n{BLUE}[TEST 1] POST /api/gdraft - Create G-Draft{RESET}")
    
    payload = {
        "tarih": "2026-05-09",
        "olcuyu_alan": "Test Mühendis",
        "ad_soyad": "Ahmet Yılmaz",
        "tesisat_sayac_no": "TS-12345",
        "mahalle": "Yenişehir",
        "cadde": "Atatürk",
        "sokak": "Çiçek",
        "no": "10/A",
        "kat_sayisi": 4,
        "toplam_daire_sayisi": 8,
        "proje_tipi": "sifir",
        "abonelik_durumu": "Aktif",
        "mahaller_belirtildi": True,
        "pencereler_menfezler_gosterildi": True,
        "mevcut_hat_tipi": "PE",
        "hat_degisecek_mi": False,
        "mutfak_balkonu": "kapali",
        "cihaz_tipi": "Kombi",
        "baca_tipi": "Hermetik",
        "baca_cikis_yeri": "Cephe",
        "ek_notlar": "Test notu",
        "drawing_data_url": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
        "symbols": [{"type": "sayac", "label": "Sayaç", "color": "#1e40af", "x": 100, "y": 100, "rotation": 0}],
        "strokes": []
    }
    
    try:
        response = requests.post(
            f"{BACKEND_URL}/gdraft",
            json=payload,
            headers={"Authorization": f"Bearer {token}"},
            timeout=15
        )
        
        if response.status_code == 200:
            data = response.json()
            required_fields = ["id", "pdf_url", "created_by_username"]
            missing_fields = [f for f in required_fields if f not in data]
            
            if missing_fields:
                results.add_fail("Create G-Draft", f"Missing fields: {missing_fields}")
                return None
            
            results.add_pass("Create G-Draft", f"ID: {data['id']}, PDF URL: {data['pdf_url']}")
            return data["id"]
        else:
            results.add_fail("Create G-Draft", f"Status {response.status_code}: {response.text}")
            return None
    except Exception as e:
        results.add_fail("Create G-Draft", str(e))
        return None


def test_list_gdrafts(results, token, created_id):
    """Test 2: List all G-Drafts"""
    print(f"\n{BLUE}[TEST 2] GET /api/gdraft - List G-Drafts{RESET}")
    
    try:
        response = requests.get(
            f"{BACKEND_URL}/gdraft",
            headers={"Authorization": f"Bearer {token}"},
            timeout=10
        )
        
        if response.status_code == 200:
            data = response.json()
            if isinstance(data, list):
                found = any(item.get("id") == created_id for item in data)
                if found:
                    results.add_pass("List G-Drafts", f"Found {len(data)} G-Drafts, including newly created one")
                else:
                    results.add_warning("List G-Drafts", f"Created G-Draft (ID: {created_id}) not found in list")
            else:
                results.add_fail("List G-Drafts", "Response is not a list")
        else:
            results.add_fail("List G-Drafts", f"Status {response.status_code}: {response.text}")
    except Exception as e:
        results.add_fail("List G-Drafts", str(e))


def test_get_gdraft(results, token, gdraft_id):
    """Test 3: Get specific G-Draft by ID"""
    print(f"\n{BLUE}[TEST 3] GET /api/gdraft/{gdraft_id} - Get Specific G-Draft{RESET}")
    
    try:
        response = requests.get(
            f"{BACKEND_URL}/gdraft/{gdraft_id}",
            headers={"Authorization": f"Bearer {token}"},
            timeout=10
        )
        
        if response.status_code == 200:
            data = response.json()
            if data.get("id") == gdraft_id:
                results.add_pass("Get Specific G-Draft", f"Retrieved G-Draft with ID: {gdraft_id}")
                return data
            else:
                results.add_fail("Get Specific G-Draft", f"ID mismatch: expected {gdraft_id}, got {data.get('id')}")
                return None
        elif response.status_code == 404:
            results.add_fail("Get Specific G-Draft", "G-Draft not found (404)")
            return None
        else:
            results.add_fail("Get Specific G-Draft", f"Status {response.status_code}: {response.text}")
            return None
    except Exception as e:
        results.add_fail("Get Specific G-Draft", str(e))
        return None


def test_get_pdf(results, token, gdraft_id):
    """Test 4: Download G-Draft PDF"""
    print(f"\n{BLUE}[TEST 4] GET /api/gdraft/{gdraft_id}/pdf - Download PDF{RESET}")
    
    try:
        response = requests.get(
            f"{BACKEND_URL}/gdraft/{gdraft_id}/pdf",
            timeout=15
        )
        
        if response.status_code == 200:
            content_type = response.headers.get("content-type", "")
            content_length = len(response.content)
            
            if "application/pdf" in content_type:
                if content_length > 1000:
                    results.add_pass("Download PDF", f"PDF downloaded successfully ({content_length} bytes)")
                else:
                    results.add_warning("Download PDF", f"PDF size is small ({content_length} bytes), may be incomplete")
            else:
                results.add_fail("Download PDF", f"Wrong content-type: {content_type}")
        elif response.status_code == 404:
            results.add_fail("Download PDF", "PDF not found (404)")
        else:
            results.add_fail("Download PDF", f"Status {response.status_code}: {response.text}")
    except Exception as e:
        results.add_fail("Download PDF", str(e))


def test_update_gdraft(results, token, gdraft_id):
    """Test 5: Update G-Draft"""
    print(f"\n{BLUE}[TEST 5] PUT /api/gdraft/{gdraft_id} - Update G-Draft{RESET}")
    
    update_payload = {
        "ad_soyad": "Mehmet Demir",
        "ek_notlar": "Updated test note"
    }
    
    try:
        response = requests.put(
            f"{BACKEND_URL}/gdraft/{gdraft_id}",
            json=update_payload,
            headers={"Authorization": f"Bearer {token}"},
            timeout=15
        )
        
        if response.status_code == 200:
            data = response.json()
            if data.get("ad_soyad") == "Mehmet Demir":
                results.add_pass("Update G-Draft", f"Successfully updated ad_soyad to 'Mehmet Demir'")
            else:
                results.add_warning("Update G-Draft", f"Update succeeded but ad_soyad is '{data.get('ad_soyad')}'")
        elif response.status_code == 404:
            results.add_fail("Update G-Draft", "G-Draft not found (404)")
        else:
            results.add_fail("Update G-Draft", f"Status {response.status_code}: {response.text}")
    except Exception as e:
        results.add_fail("Update G-Draft", str(e))


def test_rapor_association(results, token):
    """Test 7: Create G-Draft with rapor_id and verify association"""
    print(f"\n{BLUE}[TEST 7] Rapor Association Test{RESET}")
    
    try:
        # First, get list of raporlar
        response = requests.get(
            f"{BACKEND_URL}/raporlar",
            headers={"Authorization": f"Bearer {token}"},
            timeout=10
        )
        
        if response.status_code != 200:
            results.add_warning("Rapor Association", f"Could not fetch raporlar: {response.status_code}")
            return
        
        raporlar = response.json()
        if not raporlar:
            # Create a test rapor first
            print(f"  {YELLOW}No raporlar found, creating a test rapor...{RESET}")
            rapor_payload = {
                "ekipman_adi": "Test Ekipman for G-Draft",
                "kategori": "Vinç",
                "alt_kategori": "Kule Vinç",
                "firma": "Test Firma",
                "lokasyon": "Test Lokasyon",
                "marka_model": "Test Model",
                "seri_no": "TEST-001",
                "periyot": "Yıllık",
                "gecerlilik_tarihi": "2027-12-31",
                "uygunluk": "Uygun"
            }
            
            create_response = requests.post(
                f"{BACKEND_URL}/raporlar",
                json=rapor_payload,
                headers={"Authorization": f"Bearer {token}"},
                timeout=15
            )
            
            if create_response.status_code != 200:
                results.add_warning("Rapor Association", f"Could not create test rapor: {create_response.status_code}")
                return
            
            # Fetch raporlar again
            response = requests.get(
                f"{BACKEND_URL}/raporlar",
                headers={"Authorization": f"Bearer {token}"},
                timeout=10
            )
            
            if response.status_code != 200:
                results.add_warning("Rapor Association", "Could not fetch raporlar after creation")
                return
            
            raporlar = response.json()
            if not raporlar:
                results.add_warning("Rapor Association", "Still no raporlar found after creation")
                return
        
        # Pick the first rapor
        rapor = raporlar[0]
        rapor_id = rapor.get("id")
        rapor_no = rapor.get("rapor_no")
        
        # Create G-Draft with rapor_id
        payload = {
            "rapor_id": rapor_id,
            "rapor_no": rapor_no,
            "tarih": "2026-05-09",
            "olcuyu_alan": "Test Engineer",
            "ad_soyad": "Ali Veli",
            "tesisat_sayac_no": "TS-99999",
            "drawing_data_url": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
            "symbols": [],
            "strokes": []
        }
        
        response = requests.post(
            f"{BACKEND_URL}/gdraft",
            json=payload,
            headers={"Authorization": f"Bearer {token}"},
            timeout=15
        )
        
        if response.status_code != 200:
            results.add_fail("Rapor Association - Create", f"Status {response.status_code}: {response.text}")
            return
        
        gdraft_data = response.json()
        gdraft_id = gdraft_data.get("id")
        
        # Verify rapor has gdraft_ids array with new id
        response = requests.get(
            f"{BACKEND_URL}/raporlar/{rapor_id}",
            headers={"Authorization": f"Bearer {token}"},
            timeout=10
        )
        
        if response.status_code == 200:
            rapor_data = response.json()
            gdraft_ids = rapor_data.get("gdraft_ids", [])
            
            if gdraft_id in gdraft_ids:
                results.add_pass("Rapor Association", f"G-Draft {gdraft_id} successfully linked to Rapor {rapor_no}")
                # Clean up
                requests.delete(
                    f"{BACKEND_URL}/gdraft/{gdraft_id}",
                    headers={"Authorization": f"Bearer {token}"},
                    timeout=10
                )
            else:
                results.add_fail("Rapor Association", f"G-Draft ID not found in rapor's gdraft_ids array")
        else:
            results.add_fail("Rapor Association - Verify", f"Could not fetch rapor: {response.status_code}")
            
    except Exception as e:
        results.add_fail("Rapor Association", str(e))


def test_unauthorized_access(results):
    """Test 8: Verify 401 without auth token"""
    print(f"\n{BLUE}[TEST 8] Unauthorized Access Test{RESET}")
    
    try:
        response = requests.post(
            f"{BACKEND_URL}/gdraft",
            json={"tarih": "2026-05-09"},
            timeout=10
        )
        
        if response.status_code == 401:
            results.add_pass("Unauthorized Access", "Correctly returns 401 without auth token")
        elif response.status_code == 403:
            results.add_pass("Unauthorized Access", "Correctly returns 403 without auth token")
        else:
            results.add_fail("Unauthorized Access", f"Expected 401/403, got {response.status_code}")
    except Exception as e:
        results.add_fail("Unauthorized Access", str(e))


def test_delete_gdraft(results, token, gdraft_id):
    """Test 6: Delete G-Draft and verify 404 on subsequent GET"""
    print(f"\n{BLUE}[TEST 6] DELETE /api/gdraft/{gdraft_id} - Delete G-Draft{RESET}")
    
    try:
        # Delete the G-Draft
        response = requests.delete(
            f"{BACKEND_URL}/gdraft/{gdraft_id}",
            headers={"Authorization": f"Bearer {token}"},
            timeout=10
        )
        
        if response.status_code == 200:
            # Verify it's deleted by trying to GET it
            get_response = requests.get(
                f"{BACKEND_URL}/gdraft/{gdraft_id}",
                headers={"Authorization": f"Bearer {token}"},
                timeout=10
            )
            
            if get_response.status_code == 404:
                results.add_pass("Delete G-Draft", f"Successfully deleted and verified 404 on GET")
            else:
                results.add_fail("Delete G-Draft", f"Deleted but GET returned {get_response.status_code} instead of 404")
        elif response.status_code == 404:
            results.add_fail("Delete G-Draft", "G-Draft not found (404)")
        else:
            results.add_fail("Delete G-Draft", f"Status {response.status_code}: {response.text}")
    except Exception as e:
        results.add_fail("Delete G-Draft", str(e))


def main():
    print(f"\n{BLUE}{'='*80}{RESET}")
    print(f"{BLUE}EKOS G-Draft Backend Test Suite{RESET}")
    print(f"{BLUE}Backend URL: {BACKEND_URL}{RESET}")
    print(f"{BLUE}{'='*80}{RESET}")
    
    results = TestResults()
    
    # Test 0: Authentication
    token = test_authentication(results)
    if not token:
        print(f"\n{RED}Cannot proceed without authentication token{RESET}")
        results.print_summary()
        return 1
    
    # Test 1: Create G-Draft
    gdraft_id = test_create_gdraft(results, token)
    if not gdraft_id:
        print(f"\n{RED}Cannot proceed without creating a G-Draft{RESET}")
        results.print_summary()
        return 1
    
    # Test 2: List G-Drafts
    test_list_gdrafts(results, token, gdraft_id)
    
    # Test 3: Get specific G-Draft
    test_get_gdraft(results, token, gdraft_id)
    
    # Test 4: Download PDF
    test_get_pdf(results, token, gdraft_id)
    
    # Test 5: Update G-Draft
    test_update_gdraft(results, token, gdraft_id)
    
    # Test 6: Delete G-Draft (must be before rapor test to avoid conflicts)
    test_delete_gdraft(results, token, gdraft_id)
    
    # Test 7: Rapor Association
    test_rapor_association(results, token)
    
    # Test 8: Unauthorized Access
    test_unauthorized_access(results)
    
    # Print summary
    success = results.print_summary()
    return 0 if success else 1


if __name__ == "__main__":
    sys.exit(main())
